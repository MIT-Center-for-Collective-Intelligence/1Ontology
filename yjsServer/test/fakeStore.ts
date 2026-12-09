import {
  planInheritanceBreak,
  type InheritanceWrite,
} from "../lib/inheritance";
import { UPDATE_TIME } from "../lib/types";
import type {
  ChangeLog,
  Contribution,
  NodeData,
  SavedState,
  Store,
} from "../lib/types";

interface FakeData {
  nodes: Record<string, any>;
  users: Record<string, any>;
  states: Record<string, SavedState>;
  logs: ChangeLog[];
  contributions: Contribution[];
  breaks: Array<{
    nodeId: string;
    property: string;
    writes: InheritanceWrite[];
  }>;
  textWrites: Array<{ nodeId: string; property: string; text: string }>;
}

export interface FakeStore extends Store {
  data: FakeData;
  /** A write made outside the editor (the API, a script, an improvement). */
  external(nodeId: string, change: (node: NodeData) => void): void;
  watcherCount(): number;
}

/**
 * An in-memory stand-in for Firestore with the store's methods. Listeners
 * hear about a change a moment after it is written, as with Firestore.
 */
export function createFakeStore({
  nodes = {},
  users = {},
  delayMs = 0,
}: {
  nodes?: Record<string, any>;
  users?: Record<string, any>;
  delayMs?: number;
} = {}): FakeStore {
  const data: FakeData = {
    nodes: JSON.parse(JSON.stringify(nodes)),
    users: JSON.parse(JSON.stringify(users)),
    states: {},
    logs: [],
    contributions: [],
    breaks: [],
    textWrites: [],
  };
  const listeners = new Map<
    string,
    Set<(node: NodeData | null) => void>
  >();
  const loggedSessions = new Set<string>();
  const creditedSessions = new Set<string>();
  /** A clock standing in for Firestore's update times. */
  let clock = 1;
  const times: Record<string, number> = {};
  const touch = (nodeId: string) => (times[nodeId] = ++clock);
  const withTime = (nodeId: string): NodeData | null => {
    if (!data.nodes[nodeId]) return null;
    const node: NodeData = { id: nodeId, ...copy(data.nodes[nodeId]) };
    node[UPDATE_TIME] = times[nodeId] || 1;
    return node;
  };
  const wait = () => new Promise((r) => setTimeout(r, delayMs));
  const copy = <T>(v: T): T =>
    v === undefined ? (undefined as T) : JSON.parse(JSON.stringify(v));

  const notify = (nodeId: string) => {
    const set = listeners.get(nodeId);
    if (!set) return;
    const node = withTime(nodeId);
    setTimeout(() => set.forEach((fn) => fn(node)), 5);
  };

  const setText = (
    node: any,
    property: string,
    structured: boolean,
    text: string,
  ) => {
    if (property === "title") node.title = text;
    else if (structured)
      (node.textValue = node.textValue || {})[property] = text;
    else (node.properties = node.properties || {})[property] = text;
  };

  const getNode = async (nodeId: string) => {
    await wait();
    return withTime(nodeId);
  };

  const store: FakeStore = {
    data,
    getNode,
    async getUserByUid(uid) {
      await wait();
      return (
        copy(Object.values(data.users).find((u) => u.userId === uid)) || null
      );
    },
    async saveText(nodeId, property, structured, text) {
      await wait();
      setText(data.nodes[nodeId], property, structured, text);
      data.textWrites.push({ nodeId, property, text });
      const time = touch(nodeId);
      notify(nodeId);
      return time;
    },
    async loadState(key) {
      await wait();
      const s = data.states[key];
      return s
        ? { state: new Uint8Array(s.state), text: s.text, owners: s.owners }
        : null;
    },
    async saveState(key, state, text, owners) {
      await wait();
      data.states[key] = { state: Uint8Array.from(state), text, owners };
    },
    async deleteState(key) {
      delete data.states[key];
    },
    watchNode(nodeId, fn) {
      if (!listeners.has(nodeId)) listeners.set(nodeId, new Set());
      listeners.get(nodeId)!.add(fn);
      notify(nodeId);
      return () => listeners.get(nodeId)!.delete(fn);
    },
    async writeLog(log) {
      const id = `${log.nodeId}-${encodeURIComponent(
        log.modifiedProperty,
      )}-${log.sessionId}`;
      if (loggedSessions.has(id)) return false;
      loggedSessions.add(id);
      data.logs.push(copy({ ...log, id }));
      return true;
    },
    async recordContribution(c) {
      await wait();
      if (creditedSessions.has(c.sessionId)) return;
      creditedSessions.add(c.sessionId);
      data.contributions.push(copy(c));
    },
    async breakInheritance(nodeId, property) {
      const writes = await planInheritanceBreak({ nodeId, property, getNode });
      data.breaks.push({ nodeId, property, writes });
      for (const w of writes) {
        const n = data.nodes[w.nodeId];
        n.inheritance = n.inheritance || {};
        n.inheritance[property] = {
          ...(n.inheritance[property] || {}),
          ref: w.ref,
          title: w.title,
        };
        touch(w.nodeId);
        notify(w.nodeId);
      }
    },

    external(nodeId, change) {
      change(data.nodes[nodeId]);
      touch(nodeId);
      notify(nodeId);
    },
    watcherCount: () =>
      [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
  return store;
}
