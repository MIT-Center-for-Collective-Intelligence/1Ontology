import { Room } from "./room";

import type {
  ChangeLog,
  Config,
  Logger,
  NodeData,
  SearchIndex,
  SessionEntry,
  Store,
} from "./types";

const MAX_INHERITANCE_DEPTH = 20;
/** Each side of a log's text is capped so the document stays under 1 MiB. */
const MAX_LOG_TEXT_BYTES = 400000;
/** Firestore's transient error codes: deadline, resource, aborted, unavailable. */
const RETRYABLE_CODES = new Set([4, 8, 10, 14]);
const isTransient = (error: unknown): boolean =>
  RETRYABLE_CODES.has(Number((error as { code?: string | number }).code));

/** Runs `work` again after a transient Firestore error. */
async function withRetry<T>(
  work: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= attempts - 1 || !isTransient(error)) throw error;
      await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
    }
  }
}

/** A string clipped to a UTF-8 byte budget; cutting may add a replacement. */
function clip(text: string, maxBytes: number): { text: string; clipped: boolean } {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= maxBytes) return { text, clipped: false };
  return {
    text: bytes.subarray(0, maxBytes).toString("utf8"),
    clipped: true,
  };
}

/** What a room is opened for. */
export interface OpenTarget {
  name: string;
  nodeId: string;
  property: string;
  structured?: boolean;
}

/** A loaded room, and its loading while it runs. */
interface RoomEntry {
  room: Room;
  ready: Promise<void>;
  closing?: Promise<void>;
}

/** The one Firestore listener of a node's open fields. */
interface NodeWatcher {
  rooms: Set<Room>;
  unsubscribe: () => void;
}

/**
 * The open rooms: opening and loading them once, one Firestore listener per
 * node however many of its fields are open, letting idle rooms go, writing
 * the history each room reports, and closing everything on shutdown.
 */
export class RoomManager {
  store: Store;
  config: Config;
  logger: Logger;
  searchIndex?: SearchIndex | null;
  rooms: Map<string, RoomEntry>;
  watchers: Map<string, NodeWatcher>;
  evictTimers: Map<Room, NodeJS.Timeout>;
  pending: Set<Promise<void>>;
  /** nodeId -> the newest update time seen or written for it. */
  nodeTimes: Map<string, number>;

  constructor({
    store,
    config,
    logger,
    searchIndex,
  }: {
    store: Store;
    config: Config;
    logger: Logger;
    searchIndex?: SearchIndex | null;
  }) {
    this.store = store;
    this.config = config;
    this.logger = logger;
    this.searchIndex = searchIndex;
    this.rooms = new Map();
    this.watchers = new Map();
    this.evictTimers = new Map();
    this.pending = new Set();
    this.nodeTimes = new Map();
  }

  /** Remembers that a node was at least this new. */
  noteTime(nodeId: string, time: number | null | undefined): void {
    if (typeof time !== "number") return;
    if (!(this.nodeTimes.get(nodeId)! >= time))
      this.nodeTimes.set(nodeId, time);
  }

  /**
   * A snapshot older than what was already seen or written: Firestore does
   * not order a write's acknowledgement with its listeners, so one can
   * arrive late. The same time is not stale (the other open fields of the
   * node still need that snapshot).
   */
  isStale(nodeId: string, time: number | null | undefined): boolean {
    return typeof time === "number" && this.nodeTimes.get(nodeId)! > time;
  }

  /**
   * The loaded room for a field. Loading runs once however many browsers ask
   * at the same time. `chain` lists rooms whose loading waits on this one, so
   * fields that inherit from each other in a loop are refused, not awaited.
   */
  async open(
    { name, nodeId, property, structured }: OpenTarget,
    chain: string[] = [],
  ): Promise<Room> {
    if (chain.includes(name) || chain.length > MAX_INHERITANCE_DEPTH) {
      const error: Error & { code?: string } = new Error(
        `inheritance loop at ${name}`,
      );
      error.code = "inheritance-loop";
      throw error;
    }
    let entry = this.rooms.get(name);
    // A room being saved and dropped: wait, so the new one loads its last
    // save instead of an older text.
    if (entry && entry.closing) {
      await entry.closing;
      entry = this.rooms.get(name);
    }
    if (!entry || entry.room.closed) {
      const room = new Room(this, {
        name,
        nodeId,
        property,
        structured: !!structured,
      });
      const ready = room.load(chain).catch(async (error) => {
        const current = this.rooms.get(name);
        if (current && current.room === room) this.rooms.delete(name);
        room.closed = true;
        if (room.unwatch) room.unwatch();
        room.doc.destroy();
        throw error;
      });
      entry = { room, ready };
      this.rooms.set(name, entry);
    }
    await entry.ready;
    // A shutdown can close the room while it loads.
    if (entry.room.closed) {
      const error: Error & { code?: string } = new Error(
        `room ${name} closed while loading`,
      );
      error.code = "not-found";
      throw error;
    }
    return entry.room;
  }

  watchNode(nodeId: string, room: Room): () => void {
    let watcher = this.watchers.get(nodeId);
    if (!watcher) {
      const rooms = new Set<Room>();
      watcher = {
        rooms,
        unsubscribe: this.store.watchNode(nodeId, (node) => {
          for (const r of rooms) r.onNode(node);
        }),
      };
      this.watchers.set(nodeId, watcher);
    }
    watcher.rooms.add(room);
    return () => {
      watcher!.rooms.delete(room);
      if (!watcher!.rooms.size && this.watchers.get(nodeId) === watcher) {
        watcher!.unsubscribe();
        this.watchers.delete(nodeId);
        this.nodeTimes.delete(nodeId);
      }
    };
  }

  cancelEvict(room: Room): void {
    const timer = this.evictTimers.get(room);
    if (timer) clearTimeout(timer);
    this.evictTimers.delete(room);
  }

  /** Closes a room nobody uses, after a moment in case they come back. */
  maybeEvict(room: Room): void {
    if (room.closed || room.conns.size || room.dependents.size) return;
    this.cancelEvict(room);
    const timer = setTimeout(async () => {
      this.evictTimers.delete(room);
      if (room.closed || room.conns.size || room.dependents.size) return;
      const entry = this.rooms.get(room.name);
      const closing = room
        .close()
        .catch((error) =>
          this.logger.error(`room ${room.name}: closing failed`, error),
        );
      if (entry && entry.room === room) entry.closing = closing;
      await closing;
      if (this.rooms.get(room.name) === entry) this.rooms.delete(room.name);
    }, this.config.evictAfterMs);
    if (timer.unref) timer.unref();
    this.evictTimers.set(room, timer);
  }

  /** A user's editing session ended with a change: record it. */
  onSession(room: Room, entry: SessionEntry): void {
    const node = room.node || ({ id: room.nodeId } as NodeData);
    // A reference to the node, not a copy: the node itself is in `nodes`,
    // and a copy would make every history entry as big as the node.
    const fullNode: NodeData = {
      id: room.nodeId,
      title: node.title,
      ...(node.appName ? { appName: node.appName } : {}),
    };
    // Values larger than the budget are clipped and marked, so a long field
    // still gets a log instead of a document Firestore refuses.
    const previous = clip(entry.previousValue, MAX_LOG_TEXT_BYTES);
    const next = clip(entry.newValue, MAX_LOG_TEXT_BYTES);
    const log: ChangeLog = {
      sessionId: entry.sessionId,
      nodeId: room.nodeId,
      modifiedBy: entry.uname,
      modifiedProperty: room.property,
      previousValue: previous.text,
      newValue: next.text,
      valuesTruncated: previous.clipped || next.clipped,
      startedAt: entry.startedAt,
      modifiedAt: entry.endedAt,
      changeType: "change text",
      fullNode,
      baseRevision: entry.baseRevision ?? null,
      revision: entry.revision ?? null,
      charactersAdded: entry.charactersAdded ?? 0,
      charactersDeleted: entry.charactersDeleted ?? 0,
      ...(node.appName ? { appName: node.appName } : {}),
      ...(entry.collaborators.length
        ? { collaborators: entry.collaborators }
        : {}),
    };
    const credit = !this.config.noCreditUsers.includes(entry.uname);
    // Write the text first, so the log never names a text the node does not
    // hold yet. The log's id is the session id: a retry rewrites the same
    // entry, and the contribution is deduplicated by session id too, so a
    // transient failure can safely be tried again.
    const work = withRetry(async () => {
      await room.flush();
      const created = await this.store.writeLog(log);
      if (credit)
        await this.store.recordContribution({
          uname: entry.uname,
          nodeId: room.nodeId,
          property: room.property,
          sessionId: entry.sessionId,
        });
      if (
        created &&
        this.searchIndex &&
        ["title", "description"].includes(room.property)
      )
        await this.searchIndex.reindex(room.nodeId);
    }).catch((error) =>
      this.logger.error(
        `room ${room.name}: recording ${entry.uname}'s change failed`,
        error,
      ),
    );
    this.pending.add(work);
    work.finally(() => this.pending.delete(work));
  }

  stats(): { rooms: number; conns: number; watchers: number } {
    let conns = 0;
    for (const { room } of this.rooms.values()) conns += room.conns.size;
    return { rooms: this.rooms.size, conns, watchers: this.watchers.size };
  }

  /** Ends every session and writes everything, for a shutdown. */
  async shutdown(): Promise<void> {
    for (const timer of this.evictTimers.values()) clearTimeout(timer);
    this.evictTimers.clear();
    const rooms = [...this.rooms.values()].map((e) => e.room);
    await Promise.all(
      rooms.map((room) =>
        room
          .close()
          .catch((error) =>
            this.logger.error(`room ${room.name}: closing failed`, error),
          ),
      ),
    );
    this.rooms.clear();
    await Promise.all([...this.pending]);
  }
}
