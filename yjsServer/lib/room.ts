import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import type WebSocket = require("ws");

import { History } from "./history";
import { stateKey } from "./roomName";
import {
  UPDATE_TIME,
  inheritanceRef,
  mergeExternal,
  setText,
  textOf,
} from "./text";
import {
  MESSAGE_APP,
  MESSAGE_AWARENESS,
  MESSAGE_QUERY_AWARENESS,
  MESSAGE_SYNC,
  encodeAppMessage,
  readAppMessage,
} from "./protocol";
import type { RoomManager } from "./rooms";
import type {
  AppPayload,
  Config,
  Connection,
  Logger,
  NodeData,
  SessionEntry,
  Store,
  User,
} from "./types";

/** Where a change that no browser sent came from. */
export const ORIGIN = {
  LOAD: "load",
  FIRESTORE: "firestore",
  INHERIT: "inheritance",
} as const;

/** How many of our own writes are remembered, to recognise their echo. */
const RECENT_WRITES = 20;
const RECENT_WRITE_MS = 120000;

/**
 * One field being edited: its Y.Doc, the browsers connected to it, and how
 * its text reaches Firestore.
 *
 * - It is loaded (saved Yjs state, then the text in Firestore) before any
 *   browser syncs, so nobody ever sees it empty.
 * - Changes are written to Firestore a moment after they stop, and the Yjs
 *   state with them, so a browser that reconnects after a restart merges
 *   instead of duplicating.
 * - While it is open it follows its node in Firestore: a change someone made
 *   elsewhere (the API, a script, an accepted improvement) is applied to it,
 *   and its own writes are recognised and ignored.
 * - An inherited field mirrors the field it inherits from, until someone
 *   types in it; that breaks the inheritance.
 */
export class Room {
  manager: RoomManager;
  store: Store;
  config: Config;
  logger: Logger;
  name: string;
  nodeId: string;
  property: string;
  structured: boolean;
  key: string;

  doc: Y.Doc;
  text: Y.Text;
  awareness: awarenessProtocol.Awareness;
  /** ws -> { ws, user, readOnly, clientIds } */
  conns: Map<WebSocket, Connection>;
  node: NodeData | null = null;
  /** The text Firestore holds, as far as this room knows. */
  lastSaved = "";
  recentWrites: Array<{ text: string; at: number }> = [];
  stateDirty = false;
  saveTimer: NodeJS.Timeout | null = null;
  saving: Promise<void> = Promise.resolve();
  nodeQueue: Promise<void> = Promise.resolve();
  closed = false;

  /** The room this field inherits its text from, and to follow next. */
  source: Room | null = null;
  sourceRef: string | null = null;
  /** A ref this room stopped following and Firestore may still show. */
  brokenRef: string | null = null;
  /** Rooms that inherit their text from this one. */
  dependents = new Set<Room>();

  loadChain: string[] = [];
  unwatch?: () => void;

  history: History;

  constructor(
    manager: RoomManager,
    {
      name,
      nodeId,
      property,
      structured,
    }: {
      name: string;
      nodeId: string;
      property: string;
      structured: boolean;
    },
  ) {
    this.manager = manager;
    this.store = manager.store;
    this.config = manager.config;
    this.logger = manager.logger;
    this.name = name;
    this.nodeId = nodeId;
    this.property = property;
    this.structured = !!structured;
    this.key = stateKey(nodeId, property);

    this.doc = new Y.Doc({ gc: false });
    this.text = this.doc.getText("quill");
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalState(null);

    this.conns = new Map();

    this.history = new History({
      doc: this.doc,
      text: this.text,
      idleMs: this.config.sessionIdleMs,
      onSession: (entry: SessionEntry) =>
        this.manager.onSession(this, entry),
    });

    this.doc.on("update", (update, origin) =>
      this.onDocUpdate(update, origin),
    );
    this.awareness.on(
      "update",
      (
        changes: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => this.onAwarenessUpdate(changes, origin),
    );
  }

  // ---------- loading ----------

  /** @param chain the rooms whose loading waits on this one */
  async load(chain: string[] = []): Promise<void> {
    this.loadChain = [...chain, this.name];
    const node = await this.store.getNode(this.nodeId);
    // The room can be closed while it loads (a shutdown, or the manager
    // giving it up): it must not subscribe or follow anything after that.
    if (this.closed) return;
    if (!node) {
      const error: Error & { code?: string } = new Error(
        `node ${this.nodeId} not found`,
      );
      error.code = "not-found";
      throw error;
    }
    this.node = node;
    this.manager.noteTime(this.nodeId, node[UPDATE_TIME]);
    const saved = await this.store.loadState(this.key);
    if (this.closed) return;
    if (saved && saved.state && saved.state.length) {
      try {
        Y.applyUpdate(this.doc, saved.state, ORIGIN.LOAD);
      } catch (error) {
        this.logger.error(`room ${this.name}: saved state unreadable`, error);
      }
    }
    // The client id -> user mapping is kept with the saved state, so it
    // survives a restart and clients cannot change it.
    for (const [client, uname] of Object.entries(saved?.owners ?? {})) {
      const id = Number(client);
      if (Number.isInteger(id) && uname) this.history.setOwner(id, uname);
    }
    this.lastSaved = textOf(node, this.property, this.structured);
    const ref = inheritanceRef(node, this.property);
    if (ref) await this.follow(ref);
    if (this.closed) return;
    if (!this.source && this.text.toString() !== this.lastSaved) {
      // Changed elsewhere since the room was last open, or never opened.
      setText(this.text, this.lastSaved, ORIGIN.LOAD);
    }
    this.unwatch = this.manager.watchNode(this.nodeId, this);
    this.loadChain = [];
  }

  // ---------- inheritance ----------

  /**
   * Starts mirroring the field on node `ref`, or stops when it is null. When
   * the source cannot be followed (its node is gone, or fields inherit from
   * each other in a loop) the field keeps its own text; `sourceRef` still
   * names the ref, so the same one is not tried on every snapshot.
   */
  async follow(ref: string | null): Promise<void> {
    if (this.source) {
      this.source.dependents.delete(this);
      this.manager.maybeEvict(this.source);
      this.source = null;
    }
    this.sourceRef = ref;
    if (!ref) return;
    let source: Room;
    try {
      source = await this.manager.open(
        {
          name: `${ref}-${this.property}`,
          nodeId: ref,
          property: this.property,
          structured: this.structured,
        },
        this.loadChain || [],
      );
    } catch (error) {
      this.logger.warn(
        `room ${this.name}: not following ${ref}: ${(error as Error).message}`,
      );
      return;
    }
    if (this.closed || this.sourceRef !== ref) {
      this.manager.maybeEvict(source);
      return;
    }
    for (let s: Room | null = source; s; s = s.source) {
      if (s === this) {
        this.logger.warn(
          `room ${this.name}: not following ${ref}: inheritance loop`,
        );
        this.manager.maybeEvict(source);
        return;
      }
    }
    this.source = source;
    source.dependents.add(this);
    this.mirror(source.text.toString());
  }

  /** Takes the text of the field this one inherits from. */
  mirror(text: string): void {
    if (this.text.toString() !== text) setText(this.text, text, ORIGIN.INHERIT);
  }

  /**
   * Someone typed in this inherited field: it keeps its own text now. The
   * text is written before the inheritance is broken, so the node never
   * shows the field as its own with its old text.
   */
  breakInheritance(): void {
    const ref = this.sourceRef;
    this.brokenRef = ref;
    this.follow(null);
    this.logger.info(`room ${this.name}: inheritance from ${ref} broken`);
    this.flush()
      .then(() => this.store.breakInheritance(this.nodeId, this.property))
      .catch((error) =>
        this.logger.error(
          `room ${this.name}: breaking inheritance failed`,
          error,
        ),
      );
  }

  // ---------- following Firestore ----------

  /** The node changed in Firestore. Applied one at a time, in order. */
  onNode(node: NodeData | null): Promise<void> {
    this.nodeQueue = this.nodeQueue
      .then(() => this.applyNode(node))
      .catch((error) =>
        this.logger.error(`room ${this.name}: node change`, error),
      );
    return this.nodeQueue;
  }

  async applyNode(node: NodeData | null): Promise<void> {
    if (this.closed || !node) return;
    if (this.manager.isStale(this.nodeId, node[UPDATE_TIME])) return;
    this.manager.noteTime(this.nodeId, node[UPDATE_TIME]);
    this.node = node;
    if (this.property !== "title") {
      const ref = inheritanceRef(node, this.property);
      if (this.brokenRef) {
        // Our break may not have reached Firestore yet.
        if (ref === this.brokenRef) return;
        this.brokenRef = null;
      }
      if (ref !== this.sourceRef) {
        await this.follow(ref);
        if (ref) return;
      }
    }
    if (this.source) return;
    const external = textOf(node, this.property, this.structured);
    // Firestore still holds what we last knew, or one of our own writes:
    // nothing changed outside. (Comparing with the room's text instead would
    // take a snapshot from before someone's unsaved typing for a change and
    // undo the typing.)
    if (external === this.lastSaved || this.isRecentWrite(external)) return;
    const current = this.text.toString();
    if (external !== current) {
      this.logger.info(
        `room ${this.name}: applying a change made outside the editor`,
      );
      setText(
        this.text,
        mergeExternal(this.lastSaved, current, external),
        ORIGIN.FIRESTORE,
      );
    }
    this.lastSaved = external;
  }

  rememberWrite(text: string): void {
    const now = Date.now();
    this.recentWrites = this.recentWrites
      .filter((w) => now - w.at < RECENT_WRITE_MS)
      .slice(-(RECENT_WRITES - 1));
    this.recentWrites.push({ text, at: now });
  }

  isRecentWrite(text: string): boolean {
    const now = Date.now();
    return this.recentWrites.some(
      (w) => w.text === text && now - w.at < RECENT_WRITE_MS,
    );
  }

  // ---------- changes ----------

  onDocUpdate(update: Uint8Array, origin: unknown): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    const message = encoding.toUint8Array(encoder);
    for (const conn of this.conns.values()) this.send(conn, message);

    this.stateDirty = true;
    if (origin !== ORIGIN.LOAD) this.scheduleSave();
    if (this.dependents.size) {
      const text = this.text.toString();
      for (const dependent of this.dependents) dependent.mirror(text);
    }
  }

  /**
   * Binds the client id the browser named at connect. This runs before the
   * first sync, so even a catch-up that arrives before awareness can be
   * attributed. An id already bound to someone else is refused.
   */
  claimClientId(clientId: number | null, user: User): boolean {
    if (!clientId || !Number.isInteger(clientId)) return true;
    const owner = this.history.ownerOf(clientId);
    if (owner) {
      if (owner !== user.uname) {
        this.logger.warn(
          `room ${this.name}: ${user.uname} claimed ${owner}'s client id`,
        );
        return false;
      }
      return true;
    }
    this.history.setOwner(clientId, user.uname);
    this.stateDirty = true;
    this.scheduleSave();
    return true;
  }

  /**
   * Binds the client ids in an update to the connection's user. A live update
   * may only hold that user's items; a client id already bound to someone
   * else is refused. A catch-up may carry other people's items; those keep
   * their owner, and only the sender's own ids (from its awareness) are
   * bound. Returns false when a live update is not the sender's.
   */
  private claim(update: Uint8Array, conn: Connection, live: boolean): boolean {
    let decoded: ReturnType<typeof Y.decodeUpdate>;
    try {
      decoded = Y.decodeUpdate(update);
    } catch {
      return true; // applyUpdate refuses it, logged below
    }
    const ids = new Set<number>();
    for (const struct of decoded.structs)
      if (struct instanceof Y.Item) ids.add(struct.id.client);
    for (const id of ids) {
      const owner = this.history.ownerOf(id);
      if (owner) {
        if (live && owner !== conn.user.uname) {
          this.logger.warn(
            `room ${this.name}: ${conn.user.uname} sent items of ${owner}`,
          );
          conn.ws.close(4403, "not your edit");
          return false;
        }
        continue;
      }
      if (!live && !conn.clientIds.has(id)) continue;
      this.history.setOwner(id, conn.user.uname);
    }
    return true;
  }

  /** A change a browser sent: credited to its user, then applied. */
  applyClientUpdate(
    conn: Connection,
    update: Uint8Array,
    live: boolean,
  ): void {
    if (!this.claim(update, conn, live)) return;
    const own = this.history.ownChanges(update, {
      live,
      uname: conn.user.uname,
    });
    const changes = own.clients.length > 0 || own.deletions.length > 0;
    const before = this.text.toString();
    if (changes)
      this.history.before(conn.user.uname, this.node?.[UPDATE_TIME]);
    try {
      Y.applyUpdate(this.doc, update, conn);
    } catch (error) {
      this.logger.error(
        `room ${this.name}: bad update from ${conn.user.uname}`,
        error,
      );
      return;
    }
    if (changes) this.history.after(conn.user.uname, own);
    // Anything here that neither the field before held nor the source holds
    // now is the user's own: it is saved, and the inheritance is broken.
    // Not limited to live updates, since a browser that reconnects after
    // typing offline sends its typing as one catch-up update. (Excluding the
    // source's text also keeps that catch-up from breaking the inheritance
    // when it merely carries a mirrored change the room has not seen yet.)
    const after = this.text.toString();
    if (
      this.source &&
      changes &&
      after !== before &&
      after !== this.source.text.toString()
    )
      this.breakInheritance();
  }

  // ---------- saving ----------

  scheduleSave(): void {
    if (this.closed || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, this.config.saveDelayMs);
  }

  /** Writes what changed now; saves run one after another. */
  flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.saving = this.saving
      .then(() => this.write())
      .catch((error) => {
        this.logger.error(`room ${this.name}: save failed`, error);
        if (!this.closed) this.scheduleSave();
      });
    return this.saving;
  }

  async write(): Promise<void> {
    if (!this.node) return;
    const text = this.text.toString();
    // An inherited field's text lives on the node it inherits from.
    if (!this.source && text !== this.lastSaved) {
      this.rememberWrite(text);
      const time = await this.store.saveText(
        this.nodeId,
        this.property,
        this.structured,
        text,
      );
      this.manager.noteTime(this.nodeId, time);
      this.lastSaved = text;
      this.broadcastApp({ type: "saved", at: Date.now() });
    }
    if (this.stateDirty) {
      this.stateDirty = false;
      const state = Y.encodeStateAsUpdate(this.doc);
      // The attribution of the client ids that still have items, kept only on
      // the server. It is pruned to the document, so it cannot grow forever.
      const owners: Record<string, string> = {};
      for (const client of this.doc.store.clients.keys()) {
        const uname = this.history.ownerOf(client);
        if (uname) owners[String(client)] = uname;
      }
      // Firestore allows 1 MiB per document, and the state is saved with
      // the text and the owners. Checking the state alone could put it over.
      const bytes =
        state.byteLength +
        Buffer.byteLength(text, "utf8") +
        Buffer.byteLength(JSON.stringify(owners), "utf8");
      if (bytes <= this.config.maxStateBytes)
        await this.store.saveState(this.key, state, text, owners);
      else {
        // Too big for one document: the next load starts from the text.
        this.logger.warn(
          `room ${this.name}: state and text too large (${bytes} bytes), not kept`,
        );
        await this.store.deleteState(this.key);
      }
    }
  }

  // ---------- connections ----------

  addConn(conn: Connection): void {
    this.conns.set(conn.ws, conn);
    this.manager.cancelEvict(this);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, this.doc);
    this.send(conn, encoding.toUint8Array(encoder));
    const states = this.awareness.getStates();
    if (states.size) this.send(conn, this.awarenessMessage([...states.keys()]));
    this.send(
      conn,
      encodeAppMessage({ type: "hello", readOnly: conn.readOnly }),
    );
  }

  removeConn(conn: Connection): void {
    if (!this.conns.has(conn.ws)) return;
    this.conns.delete(conn.ws);
    awarenessProtocol.removeAwarenessStates(
      this.awareness,
      [...conn.clientIds],
      null,
    );
    const stillHere = [...this.conns.values()].some(
      (c) => c.user.uname === conn.user.uname,
    );
    if (!stillHere)
      this.history.end(
        conn.user.uname,
        "disconnect",
        this.node?.[UPDATE_TIME],
      );
    if (this.conns.size === 0) {
      this.flush();
      this.manager.maybeEvict(this);
    }
  }

  onMessage(conn: Connection, data: WebSocket.Data): void {
    if (this.closed) return;
    let decoder: decoding.Decoder;
    let type: number;
    try {
      decoder = decoding.createDecoder(new Uint8Array(data as ArrayBuffer));
      type = decoding.readVarUint(decoder);
    } catch {
      return;
    }
    try {
      switch (type) {
        case MESSAGE_SYNC: {
          const step = decoding.readVarUint(decoder);
          if (step === syncProtocol.messageYjsSyncStep1) {
            const encoder = encoding.createEncoder();
            encoding.writeVarUint(encoder, MESSAGE_SYNC);
            syncProtocol.writeSyncStep2(
              encoder,
              this.doc,
              decoding.readVarUint8Array(decoder),
            );
            this.send(conn, encoding.toUint8Array(encoder));
          } else if (
            step === syncProtocol.messageYjsSyncStep2 ||
            step === syncProtocol.messageYjsUpdate
          ) {
            const update = decoding.readVarUint8Array(decoder);
            // A read-only browser's changes are not taken.
            if (!conn.readOnly)
              this.applyClientUpdate(
                conn,
                update,
                step === syncProtocol.messageYjsUpdate,
              );
          }
          break;
        }
        case MESSAGE_AWARENESS:
          awarenessProtocol.applyAwarenessUpdate(
            this.awareness,
            decoding.readVarUint8Array(decoder),
            conn,
          );
          break;
        case MESSAGE_QUERY_AWARENESS:
          this.send(
            conn,
            this.awarenessMessage([...this.awareness.getStates().keys()]),
          );
          break;
        case MESSAGE_APP: {
          const message = readAppMessage(decoder);
          // Another tab of the same user may still have the field open.
          if (
            message &&
            message.type === "blur" &&
            ![...this.conns.values()].some(
              (c) =>
                c !== conn && c.user.uname === conn.user.uname,
            )
          )
            this.history.end(
              conn.user.uname,
              "blur",
              this.node?.[UPDATE_TIME],
            );
          break;
        }
        default:
          // Older browsers send other messages; nothing to do with them.
          break;
      }
    } catch (error) {
      this.logger.error(
        `room ${this.name}: message from ${conn.user.uname}`,
        error,
      );
    }
  }

  onAwarenessUpdate(
    {
      added,
      updated,
      removed,
    }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void {
    const changed = added.concat(updated, removed);
    const originConn = origin as Connection | null;
    const conn = originConn && this.conns.get(originConn.ws);
    if (conn) {
      // A reconnecting browser's awareness state is usually unchanged (the
      // server still knows it), so its id arrives as `updated`, not `added`.
      for (const id of added) conn.clientIds.add(id);
      for (const id of updated) conn.clientIds.add(id);
      for (const id of removed) conn.clientIds.delete(id);
    }
    if (!changed.length) return;
    const message = this.awarenessMessage(changed);
    for (const c of this.conns.values()) this.send(c, message);
  }

  awarenessMessage(clients: number[]): Uint8Array {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, clients),
    );
    return encoding.toUint8Array(encoder);
  }

  broadcastApp(payload: AppPayload): void {
    const message = encodeAppMessage(payload);
    for (const conn of this.conns.values()) this.send(conn, message);
  }

  send(conn: Connection, message: Uint8Array): void {
    const ws = conn.ws;
    if (ws.readyState !== 1) return; // OPEN
    try {
      ws.send(message, (error?: Error) => {
        if (error) ws.terminate();
      });
    } catch {
      ws.terminate();
    }
  }

  // ---------- closing ----------

  /** Ends every session, saves, and lets go of the document. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.history.endAll("closed", this.node?.[UPDATE_TIME]);
    await this.flush();
    this.closed = true;
    if (this.unwatch) this.unwatch();
    if (this.source) {
      this.source.dependents.delete(this);
      this.manager.maybeEvict(this.source);
      this.source = null;
    }
    this.history.destroy();
    this.awareness.destroy();
    this.doc.destroy();
  }
}
