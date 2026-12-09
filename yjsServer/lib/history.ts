import { randomUUID } from "crypto";
import * as Y from "yjs";

import type { SessionEntry } from "./types";

/**
 * Who changed what in one field. Every client id is bound to the user whose
 * verified connection first sent it (and the mapping is kept in the room's
 * Y.Doc, so it survives a restart); edits are credited only to that user.
 * A user's editing session runs from their first change until they leave the
 * field, stop typing for a while, disconnect, or the room closes. At its end
 * the session is told as the field before it and the field with only that
 * user's changes applied: what someone else typed meanwhile is in neither.
 * The record carries a server-assigned session id and the node's Firestore
 * revisions, so it can be ordered and written idempotently.
 *
 * The room's Y.Doc keeps deleted text (gc off), so a deletion can still be
 * shown at the end of a session.
 */

const MAX_DELETIONS = 50000;

/** A range of items one user deleted. */
interface Deletion {
  client: number;
  clock: number;
  len: number;
  uname: string;
}

/** What a user's session has changed so far. */
interface Session {
  id: string;
  start: Y.Snapshot;
  baseRevision: number | null;
  startedAt: Date;
  lastAt: number;
  others: Set<string>;
  timer: NodeJS.Timeout | null;
}

export interface Description {
  before: string;
  after: string;
  charactersAdded: number;
  charactersDeleted: number;
}

/** The changes of one received update that are the sender's own. */
export interface OwnChanges {
  clients: number[];
  deletions: Array<{ client: number; clock: number; len: number }>;
}

export class History {
  doc: Y.Doc;
  text: Y.Text;
  idleMs: number;
  onSession: (entry: SessionEntry) => void;
  /** Y client id -> uname of the user whose browser created its items. */
  owners: Map<number, string>;
  /** Ranges of items each user deleted. */
  deletions: Deletion[];
  sessions: Map<string, Session>;

  constructor({
    doc,
    text,
    idleMs,
    onSession,
  }: {
    doc: Y.Doc;
    text: Y.Text;
    idleMs: number;
    onSession: (entry: SessionEntry) => void;
  }) {
    this.doc = doc;
    this.text = text;
    this.idleMs = idleMs;
    this.onSession = onSession;
    this.owners = new Map();
    this.deletions = [];
    this.sessions = new Map();
  }

  /** Binds a client id to the user whose verified connection sent it. */
  setOwner(client: number, uname: string): void {
    this.owners.set(client, uname);
  }

  /** The user a client id belongs to, if the server bound it. */
  ownerOf(client: number): string | undefined {
    return this.owners.get(client);
  }

  /**
   * The changes of a received update that are the sender's own. A live
   * update holds only the sender's edits. A catch-up (sync step 2, sent on
   * reconnecting) can also carry other people's edits the server missed, so
   * only the items bound to the sender are taken, and no deletions.
   */
  ownChanges(
    update: Uint8Array,
    { live, uname }: { live: boolean; uname: string },
  ): OwnChanges {
    let decoded: ReturnType<typeof Y.decodeUpdate>;
    try {
      decoded = Y.decodeUpdate(update);
    } catch {
      return { clients: [], deletions: [] };
    }
    const clients = new Set<number>();
    for (const struct of decoded.structs) {
      if (struct instanceof Y.Item) {
        const client = struct.id.client;
        if (this.owners.get(client) === uname) clients.add(client);
      }
    }
    const deletions: OwnChanges["deletions"] = [];
    if (live) {
      decoded.ds.clients.forEach((items, client) => {
        for (const item of items)
          deletions.push({ client, clock: item.clock, len: item.len });
      });
    }
    return { clients: [...clients], deletions };
  }

  /** Called before a user's change is applied: starts their session. */
  before(uname: string, baseRevision?: number | null): void {
    if (this.sessions.has(uname)) return;
    this.sessions.set(uname, {
      id: randomUUID(),
      start: Y.snapshot(this.doc),
      baseRevision: typeof baseRevision === "number" ? baseRevision : null,
      startedAt: new Date(),
      lastAt: Date.now(),
      others: new Set(),
      timer: null,
    });
  }

  /** Called after a user's change is applied: credits it to them. */
  after(uname: string, own: OwnChanges): void {
    for (const d of own.deletions) this.deletions.push({ ...d, uname });
    if (this.deletions.length > MAX_DELETIONS)
      this.deletions.splice(0, this.deletions.length - MAX_DELETIONS);

    const session = this.sessions.get(uname);
    if (!session) return;
    session.lastAt = Date.now();
    for (const [other, s] of this.sessions) {
      if (other === uname) continue;
      s.others.add(uname);
      session.others.add(other);
    }
    if (session.timer) clearTimeout(session.timer);
    session.timer = setTimeout(() => this.end(uname, "idle"), this.idleMs);
    if (session.timer.unref) session.timer.unref();
  }

  /** The user who deleted the item with this id, if the server saw it. */
  deleterOf(id: Y.ID): string | undefined {
    for (const d of this.deletions)
      if (
        d.client === id.client &&
        id.clock >= d.clock &&
        id.clock < d.clock + d.len
      )
        return d.uname;
    return undefined;
  }

  /** The field before the session and with only this user's changes. */
  describe(uname: string, session: Session): Description {
    const end = Y.snapshot(this.doc);
    const delta = this.text.toDelta(end, session.start, (type, id) => ({
      type,
      user: type === "added" ? this.owners.get(id.client) : this.deleterOf(id),
    }));
    let before = "";
    let after = "";
    let charactersAdded = 0;
    let charactersDeleted = 0;
    for (const op of delta) {
      if (typeof op.insert !== "string") continue;
      const change =
        op.attributes && (op.attributes.ychange as {
          type: string;
          user?: string;
        });
      if (!change) {
        before += op.insert;
        after += op.insert;
      } else if (change.type === "added") {
        if (change.user === uname) {
          after += op.insert;
          charactersAdded += op.insert.length;
        }
      } else {
        before += op.insert;
        if (change.user !== uname) after += op.insert;
        else charactersDeleted += op.insert.length;
      }
    }
    return { before, after, charactersAdded, charactersDeleted };
  }

  /** Ends a user's session; reports it when it changed the field. */
  end(
    uname: string,
    reason: string,
    revision?: number | null,
  ): SessionEntry | null {
    const session = this.sessions.get(uname);
    if (!session) return null;
    this.sessions.delete(uname);
    if (session.timer) clearTimeout(session.timer);
    let described;
    try {
      described = this.describe(uname, session);
    } catch (error) {
      console.error("history: could not describe a session", error);
      return null;
    }
    if (described.before === described.after) return null;
    const entry: SessionEntry = {
      sessionId: session.id,
      uname,
      previousValue: described.before,
      newValue: described.after,
      startedAt: session.startedAt,
      endedAt: new Date(),
      collaborators: [...session.others].filter((u) => u && u !== uname),
      reason,
      baseRevision: session.baseRevision,
      revision: typeof revision === "number" ? revision : null,
      charactersAdded: described.charactersAdded,
      charactersDeleted: described.charactersDeleted,
    };
    this.onSession(entry);
    return entry;
  }

  endAll(reason: string, revision?: number | null): void {
    for (const uname of [...this.sessions.keys()])
      this.end(uname, reason, revision);
  }

  /** Whether this user still has an editing session open. */
  hasSession(uname: string): boolean {
    return this.sessions.has(uname);
  }

  destroy(): void {
    for (const s of this.sessions.values()) if (s.timer) clearTimeout(s.timer);
    this.sessions.clear();
  }
}
