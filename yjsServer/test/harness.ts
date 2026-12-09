import WebSocket = require("ws");
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";

import { createApp, type App } from "../lib/app";
import { createFakeStore, type FakeStore } from "./fakeStore";
import { MESSAGE_APP } from "../lib/protocol";
import type {
  AppPayload,
  ConfigOverrides,
  SearchIndex,
  Store,
} from "../lib/types";

const quietLogger = { info() {}, warn() {}, error() {}, log() {} };

/** Everything started, so a failed test cannot leave the process running. */
const started = {
  apps: new Set<App>(),
  clients: new Set<Client>(),
};
export async function cleanup() {
  for (const c of started.clients) c.close();
  started.clients.clear();
  for (const app of started.apps) await app.shutdown().catch(() => {});
  started.apps.clear();
}

/** Fast timings so tests do not wait seconds. */
const TEST_CONFIG: ConfigOverrides = {
  saveDelayMs: 40,
  evictAfterMs: 80,
  sessionIdleMs: 300,
  pingIntervalMs: 60000,
};

/** Users and nodes most tests start from. */
const baseUsers: Record<string, any> = {
  ana: { uname: "ana", userId: "uid-ana", fName: "Ana", lName: "A" },
  bo: { uname: "bo", userId: "uid-bo", fName: "Bo", lName: "B" },
  admin: {
    uname: "admin",
    userId: "uid-admin",
    fName: "Ad",
    lName: "Min",
    manageLock: true,
  },
};
const baseNodes: Record<string, any> = {
  n1: {
    title: "Analyze data",
    properties: { description: "Look at the numbers." },
    inheritance: {},
  },
};

interface StartOptions {
  nodes?: Record<string, any>;
  users?: Record<string, any>;
  store?: FakeStore;
  config?: ConfigOverrides;
  searchIndex?: SearchIndex | null;
}

/** Starts a server on a free port with a fake store. */
export async function startServer({
  nodes = baseNodes,
  users = baseUsers,
  store,
  config = {},
  searchIndex,
}: StartOptions = {}) {
  const s = store || createFakeStore({ nodes, users });
  const app = createApp({
    store: s,
    // A token is "tok-<uid>"; anything else is refused.
    verifyIdToken: async (token) => {
      if (!token.startsWith("tok-")) {
        const e: Error & { code?: string } = new Error("bad token");
        e.code = "auth/argument-error";
        throw e;
      }
      return { uid: token.slice(4) };
    },
    searchIndex,
    config: { ...TEST_CONFIG, ...config },
    logger: quietLogger,
  });
  const address = await app.listen(0, "127.0.0.1");
  const shutdown = app.shutdown;
  let stopped: Promise<void> | null = null;
  app.shutdown = () => (stopped = stopped || shutdown());
  started.apps.add(app);
  return { app, store: s, url: `ws://127.0.0.1:${address.port}/ws` };
}

export interface ClientOptions {
  nodeId?: string;
  property?: string;
  uname?: string;
  token?: string;
  structured?: boolean;
  doc?: Y.Doc;
  clientId?: number;
}

export interface Client {
  doc: Y.Doc;
  text: Y.Text;
  provider: WebsocketProvider;
  closes: Array<number | undefined>;
  app: AppPayload[];
  type(index: number, str: string): void;
  erase(index: number, len: number): void;
  blur(): void;
  synced(): Promise<boolean>;
  close(): void;
}

/** A browser editing one field. */
export function connect(
  url: string,
  {
    nodeId = "n1",
    property = "description",
    uname = "ana",
    token,
    structured,
    doc,
    clientId,
  }: ClientOptions = {},
): Client {
  const ydoc = doc || new Y.Doc();
  const params: Record<string, string> = {
    nodeId,
    property,
    token: token === undefined ? `tok-uid-${uname}` : token,
    ...(clientId !== undefined ? { clientId: String(clientId) } : {}),
  };
  if (structured) params.type = "structured";
  const provider = new WebsocketProvider(url, `${nodeId}-${property}`, ydoc, {
    // The provider types its polyfill after the browser's WebSocket.
    WebSocketPolyfill: WebSocket as any,
    params,
    disableBc: true,
    maxBackoffTime: 100,
  });
  provider.awareness.setLocalStateField("user", { name: uname, uname });
  const closes: Array<number | undefined> = [];
  const app: AppPayload[] = [];
  provider.on("connection-close", (event?: { code?: number }) =>
    closes.push(event && event.code),
  );
  provider.messageHandlers[MESSAGE_APP] = (_encoder, decoder) => {
    app.push(JSON.parse(decoding.readVarString(decoder)) as AppPayload);
  };
  const text = ydoc.getText("quill");
  let closed = false;
  const client: Client = {
    doc: ydoc,
    text,
    provider,
    closes,
    app,
    type(index, str) {
      text.insert(index, str);
    },
    erase(index, len) {
      text.delete(index, len);
    },
    blur() {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_APP);
      encoding.writeVarString(encoder, JSON.stringify({ type: "blur" }));
      provider.ws!.send(encoding.toUint8Array(encoder));
    },
    synced: () => waitFor(() => provider.synced),
    close() {
      if (closed) return;
      closed = true;
      try {
        provider.destroy();
      } catch {
        provider.disconnect();
      }
      // The provider leaves its awareness's timer running.
      provider.awareness.destroy();
    },
  };
  started.clients.add(client);
  return client;
}

export async function waitFor<T>(
  check: () => T | Promise<T>,
  {
    timeout = 3000,
    interval = 10,
    message,
  }: { timeout?: number; interval?: number; message?: string } = {},
): Promise<T> {
  const start = Date.now();
  for (;;) {
    let ok: unknown = false;
    try {
      ok = await check();
    } catch {
      ok = false;
    }
    if (ok) return ok as T;
    if (Date.now() - start > timeout)
      throw new Error(message || `timed out waiting for ${check}`);
    await new Promise((r) => setTimeout(r, interval));
  }
}

export const sleep = (ms: number) =>
  new Promise((r) => setTimeout(r, ms));

export {
  baseNodes,
  baseUsers,
  createFakeStore,
  TEST_CONFIG,
  type Store,
};
