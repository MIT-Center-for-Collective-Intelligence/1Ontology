import type { Timestamp } from "firebase-admin/firestore";
import type WebSocket = require("ws");

/** What the server logs through; tests pass a quiet one. */
export type Logger = Pick<Console, "info" | "warn" | "error">;

/**
 * When Firestore last changed a node, in microseconds, kept on the node
 * object under a symbol so it never reaches Firestore or a log.
 */
export const UPDATE_TIME: unique symbol = Symbol("updateTime");

/** A field's text on a node, with when Firestore last changed the node. */
export interface NodeData {
  id: string;
  title?: string;
  appName?: string;
  deleted?: boolean;
  locked?: boolean;
  oNetTask?: boolean;
  properties?: Record<string, any>;
  textValue?: Record<string, any>;
  inheritance?: Record<string, Inheritance | undefined>;
  specializations?: SpecializationCollection[];
  contributors?: string[];
  contributorsByProperty?: Record<string, string[] | undefined>;
  [UPDATE_TIME]?: number;
}

export interface Inheritance {
  ref?: string | null;
  title?: string;
  inheritanceType?: string;
}

export interface SpecializationCollection {
  collectionName?: string;
  nodes?: Array<{ id?: string } | null> | null;
}

/** The `users` document of a signed-in account. */
export interface UserData {
  uname?: string;
  userId?: string;
  fName?: string;
  lName?: string;
  manageLock?: boolean;
  reputations?: number;
  lasChangeMadeAt?: unknown;
}

/** A signed-in user, as the server needs them. */
export interface User {
  uid: string;
  uname: string;
  fullname: string;
  manageLock: boolean;
}

/** How the server behaves; see DEFAULT_CONFIG in app.ts. */
export interface Config {
  saveDelayMs: number;
  evictAfterMs: number;
  sessionIdleMs: number;
  maxStateBytes: number;
  noCreditUsers: readonly string[];
  pingIntervalMs: number;
}

export type ConfigOverrides = Partial<Config>;

/** A field's saved Yjs state, with the text it held and, server-side only,
 * which user each client id belongs to. */
export interface SavedState {
  state: Uint8Array;
  text?: unknown;
  owners?: Record<string, string>;
}

/** One history entry: a user's editing session that changed the field. */
export interface SessionEntry {
  /** Assigned by the server; also the log's document id, so a retry
   * writes the same entry instead of a second one. */
  sessionId: string;
  uname: string;
  previousValue: string;
  newValue: string;
  startedAt: Date;
  endedAt: Date;
  collaborators: string[];
  reason: string;
  /** The node's Firestore revision when the session started and ended. */
  baseRevision?: number | null;
  revision?: number | null;
  charactersAdded?: number;
  charactersDeleted?: number;
}

/** What the server writes to `nodeLogs`. */
export interface ChangeLog {
  /** Set by the store as the document id; not a field. */
  id?: string;
  sessionId: string;
  nodeId: string;
  modifiedBy: string;
  modifiedProperty: string;
  previousValue: string;
  newValue: string;
  startedAt: Date;
  modifiedAt: Date;
  changeType: string;
  /** A minimal reference: the node itself is in `nodes`. */
  fullNode?: NodeData | null;
  baseRevision?: number | null;
  revision?: number | null;
  charactersAdded?: number;
  charactersDeleted?: number;
  /** Set when a value was clipped to fit the document. */
  valuesTruncated?: boolean;
  appName?: string;
  collaborators?: string[];
  [field: string]: unknown;
}

export interface Contribution {
  uname: string;
  nodeId: string;
  property: string;
  /** Makes crediting this session idempotent. */
  sessionId: string;
}

/** Everything the server reads and writes in Firestore. */
export interface Store {
  getNode(nodeId: string): Promise<NodeData | null>;
  getUserByUid(uid: string): Promise<UserData | null>;
  /** Returns when the write landed, in microseconds. */
  saveText(
    nodeId: string,
    property: string,
    structured: boolean,
    text: string,
  ): Promise<number | null>;
  loadState(key: string): Promise<SavedState | null>;
  saveState(
    key: string,
    state: Uint8Array,
    text: string,
    owners: Record<string, string>,
  ): Promise<void>;
  deleteState(key: string): Promise<void>;
  watchNode(
    nodeId: string,
    onNode: (node: NodeData | null) => void,
  ): () => void;
  /** Returns false when this session's log was already written. */
  writeLog(log: ChangeLog): Promise<boolean>;
  recordContribution(contribution: Contribution): Promise<void>;
  breakInheritance(nodeId: string, property: string): Promise<void>;
}

/** Asks the app to reindex a node after its title or description changed. */
export interface SearchIndex {
  reindex(nodeId: string): Promise<void>;
}

/** The small JSON messages the browser and the server exchange. */
export type AppPayload =
  | { type: "hello"; readOnly: boolean }
  | { type: "saved"; at: number }
  | { type: "blur" };

/** One browser connected to a room. */
export interface Connection {
  ws: WebSocket;
  user: User;
  readOnly: boolean;
  clientIds: Set<number>;
}

/** Where one client id's edits are attributed, as a Y.Map value. */
export interface ClientOwner {
  uname: string;
}

/** Firestore Timestamp -> microseconds. */
export function micros(timestamp: Timestamp | null | undefined) {
  return timestamp
    ? timestamp.seconds * 1e6 + Math.floor(timestamp.nanoseconds / 1000)
    : null;
}
