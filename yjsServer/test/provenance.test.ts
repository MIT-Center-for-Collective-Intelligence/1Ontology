import { test, after } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";

import {
  startServer,
  connect,
  waitFor,
  sleep,
  cleanup,
  baseNodes,
  baseUsers,
} from "./harness";

after(cleanup);

test("a client id belongs to the user whose verified connection first sent it", async () => {
  const { app, store, url } = await startServer();
  const anaDoc = new Y.Doc();
  anaDoc.clientID = 424242;
  const ana = connect(url, { uname: "ana", doc: anaDoc });
  await ana.synced();
  ana.type(0, "Mine. ");
  await waitFor(
    () =>
      store.data.nodes.n1.properties.description ===
      "Mine. Look at the numbers.",
  );
  const room = app.rooms.rooms.get("n1-description")!.room;

  // A crafted client sends an update carrying Ana's client id. (Yjs renames
  // a client id a doc already knows, so the raw server guard is tested.)
  const forged = new Y.Doc();
  forged.clientID = 424242;
  forged.getText("quill").insert(0, "Forged. ");
  let closedCode: number | undefined;
  const bo = {
    ws: {
      readyState: 1,
      close(code: number) {
        closedCode = code;
      },
    },
    user: { uname: "bo" },
    readOnly: false,
    clientIds: new Set<number>(),
  };
  room.applyClientUpdate(
    bo as Parameters<typeof room.applyClientUpdate>[0],
    Y.encodeStateAsUpdate(forged),
    true,
  );
  await sleep(20);
  assert.equal(closedCode, 4403, "the forged update closes the socket");
  assert.equal(ana.text.toString(), "Mine. Look at the numbers.");

  ana.blur();
  await waitFor(() => store.data.logs.length === 1);
  assert.equal(store.data.logs[0].modifiedBy, "ana");
  assert.equal(store.data.contributions.length, 1);
  ana.close();
  await app.shutdown();
});

test("typing while disconnected is credited to its user on reconnecting", async () => {
  const { app, store, url } = await startServer();
  const ana = connect(url, { uname: "ana" });
  await ana.synced();
  ana.provider.disconnect();
  ana.type(0, "Offline. ");
  await sleep(50);
  ana.provider.connect();
  await ana.synced();
  await ana.blur();
  await waitFor(() => store.data.logs.length === 1);

  const [log] = store.data.logs;
  assert.equal(log.modifiedBy, "ana");
  assert.equal(log.previousValue, "Look at the numbers.");
  assert.equal(log.newValue, "Offline. Look at the numbers.");
  assert.ok(log.sessionId, "the server names the session");
  assert.ok(log.startedAt instanceof Date || typeof log.startedAt === "string");
  assert.ok(log.charactersAdded! >= "Offline. ".trimEnd().length);
  await waitFor(() => store.data.contributions.length === 1);
  assert.deepEqual(
    store.data.contributions.map((c) => c.uname),
    ["ana"],
  );
  ana.close();
  await app.shutdown();
});

test("a blur in one tab does not end the session of another tab", async () => {
  const { app, url } = await startServer();
  const first = connect(url, { uname: "ana" });
  const second = connect(url, { uname: "ana" });
  await first.synced();
  await second.synced();
  first.type(0, "One. ");
  await waitFor(() => second.text.toString() === "One. Look at the numbers.");
  second.type(second.text.length, " Two.");
  await waitFor(() => second.text.toString().endsWith(" Two."));

  first.blur();
  await sleep(100);
  const room = app.rooms.rooms.get("n1-description")!.room;
  assert.ok(room.history.hasSession("ana"), "the other tab keeps it open");
  second.blur();
  await waitFor(() => room.history.hasSession("ana") === false);

  first.close();
  second.close();
  await app.shutdown();
});

test("a client id in the connection URL is refused before the first sync", async () => {
  const { app, store, url } = await startServer();
  const anaDoc = new Y.Doc();
  anaDoc.clientID = 424242;
  const ana = connect(url, { uname: "ana", doc: anaDoc });
  await ana.synced();
  ana.type(0, "Mine. ");
  await waitFor(
    () =>
      store.data.nodes.n1.properties.description ===
      "Mine. Look at the numbers.",
  );

  const bo = connect(url, { uname: "bo", clientId: 424242 });
  await waitFor(() => bo.closes.includes(4403));
  await sleep(100);
  assert.equal(ana.text.toString(), "Mine. Look at the numbers.");
  ana.close();
  bo.close();
  await app.shutdown();
});

test("a transient log write is retried and still credited once", async () => {
  const { createFakeStore } = await import("./harness");
  const store = createFakeStore({ nodes: baseNodes, users: baseUsers });
  const write = store.writeLog;
  let calls = 0;
  store.writeLog = (log) => {
    calls += 1;
    if (calls === 1) {
      const error: Error & { code?: number } = new Error("unavailable");
      error.code = 14;
      return Promise.reject(error);
    }
    return write(log);
  };
  const { app, url } = await startServer({ store });
  const ana = connect(url, { uname: "ana" });
  await ana.synced();
  ana.type(0, "Again. ");
  ana.blur();
  await waitFor(() => store.data.logs.length === 1);
  await waitFor(() => store.data.contributions.length === 1);
  assert.equal(calls, 2);
  assert.equal(store.data.logs[0].modifiedBy, "ana");
  ana.close();
  await app.shutdown();
});

test("a text too large for a log is clipped and marked", async () => {
  const { startServer } = await import("./harness");
  const { app, store, url } = await startServer();
  const ana = connect(url, { uname: "ana" });
  await ana.synced();
  const room = app.rooms.rooms.get("n1-description")!.room;
  const huge = "x".repeat(450000);
  app.rooms.onSession(room, {
    sessionId: "large-session",
    uname: "ana",
    previousValue: huge,
    newValue: "y".repeat(450000),
    startedAt: new Date(),
    endedAt: new Date(),
    collaborators: [],
    reason: "blur",
  });
  await waitFor(() => store.data.logs.length === 1);
  const [log] = store.data.logs;
  assert.equal(log.valuesTruncated, true);
  assert.ok(Buffer.byteLength(log.previousValue, "utf8") <= 400000);
  assert.ok(Buffer.byteLength(log.newValue, "utf8") <= 400000);
  ana.close();
  await app.shutdown();
});

test("client id ownership survives a restart", async () => {
  const { createFakeStore, baseNodes, baseUsers } = await import("./harness");
  const store = createFakeStore({ nodes: baseNodes, users: baseUsers });
  const first = await startServer({ store });
  const anaDoc = new Y.Doc();
  anaDoc.clientID = 555;
  const ana = connect(first.url, { uname: "ana", doc: anaDoc });
  await ana.synced();
  ana.type(0, "First. ");
  await waitFor(
    () => store.data.states["n1-description"]?.owners?.["555"] === "ana",
  );
  ana.close();
  await first.app.shutdown();

  // A new instance loads the mapping with the saved state.
  const second = await startServer({ store });
  const again = connect(second.url, { uname: "ana", doc: anaDoc });
  await again.synced();
  const room = second.app.rooms.rooms.get("n1-description")!.room;
  const forged = new Y.Doc();
  forged.clientID = 555;
  forged.getText("quill").insert(0, "Forged. ");
  let closedCode: number | undefined;
  const bo = {
    ws: {
      readyState: 1,
      close(code: number) {
        closedCode = code;
      },
    },
    user: { uname: "bo" },
    readOnly: false,
    clientIds: new Set<number>(),
  };
  room.applyClientUpdate(
    bo as Parameters<typeof room.applyClientUpdate>[0],
    Y.encodeStateAsUpdate(forged),
    true,
  );
  await sleep(20);
  assert.equal(closedCode, 4403);
  assert.equal(again.text.toString(), "First. Look at the numbers.");
  again.close();
  await second.app.shutdown();
});

test("writing the same session twice logs and credits it once", async () => {
  const { createFakeStore } = await import("./harness");
  const store = createFakeStore({
    nodes: { n1: { title: "Analyze data", properties: { description: "a" } } },
    users: {},
  });
  const log = {
    sessionId: "s1",
    nodeId: "n1",
    modifiedBy: "ana",
    modifiedProperty: "description",
    previousValue: "a",
    newValue: "b",
    startedAt: new Date(),
    modifiedAt: new Date(),
    changeType: "change text",
  };
  assert.equal(await store.writeLog(log), true);
  assert.equal(await store.writeLog(log), false);
  assert.equal(store.data.logs.length, 1);
  await store.recordContribution({
    uname: "ana",
    nodeId: "n1",
    property: "description",
    sessionId: "s1",
  });
  await store.recordContribution({
    uname: "ana",
    nodeId: "n1",
    property: "description",
    sessionId: "s1",
  });
  assert.equal(store.data.contributions.length, 1);
});
