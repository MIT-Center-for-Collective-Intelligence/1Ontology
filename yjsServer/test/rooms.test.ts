import { test, after } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";

import {
  startServer,
  connect,
  waitFor,
  sleep,
  createFakeStore,
  baseNodes,
  baseUsers,
  cleanup,
} from "./harness";

after(cleanup);

test("two people typing in one field both keep their text, and it is saved", async () => {
  const { app, store, url } = await startServer();
  const ana = connect(url, { uname: "ana" });
  const bo = connect(url, { uname: "bo" });
  await ana.synced();
  await bo.synced();
  assert.equal(ana.text.toString(), "Look at the numbers.");

  ana.type(0, "First, ");
  bo.type(bo.text.length, " Then decide.");
  const expected = "First, Look at the numbers. Then decide.";
  await waitFor(
    () => ana.text.toString() === expected && bo.text.toString() === expected,
  );
  await waitFor(() => store.data.nodes.n1.properties.description === expected);
  await waitFor(() => ana.app.some((m) => m.type === "saved"));

  ana.close();
  bo.close();
  await app.shutdown();
});

test("the text is loaded before the first sync, even when Firestore is slow", async () => {
  const store = createFakeStore({
    nodes: baseNodes,
    users: baseUsers,
    delayMs: 150,
  });
  const { app, url } = await startServer({ store });
  const ana = connect(url);
  const seen: string[] = [];
  ana.provider.on("sync", (synced: boolean) => {
    if (synced) seen.push(ana.text.toString());
  });
  await ana.synced();
  assert.equal(seen[0], "Look at the numbers.");
  ana.close();
  await app.shutdown();
});

test("connections without a valid user, node or access are refused", async () => {
  const nodes = {
    ...baseNodes,
    secret: {
      title: "Hidden",
      appName: "final-hierarchy-and-development-copy",
      properties: {},
    },
  };
  const { app, url } = await startServer({ nodes });
  const noToken = connect(url, { token: "" });
  const badToken = connect(url, { token: "forged" });
  const unknownUser = connect(url, { token: "tok-uid-nobody" });
  const noNode = connect(url, { nodeId: "missing" });
  const restricted = connect(url, { nodeId: "secret", property: "title" });
  await waitFor(() => noToken.closes.includes(4401));
  await waitFor(() => badToken.closes.includes(4401));
  await waitFor(() => unknownUser.closes.includes(4401));
  await waitFor(() => noNode.closes.includes(4404));
  await waitFor(() => restricted.closes.includes(4403));
  for (const c of [noToken, badToken, unknownUser, noNode, restricted])
    c.close();
  await app.shutdown();
});

test("a locked node is read-only for someone who cannot manage locks", async () => {
  const nodes = { n1: { ...baseNodes.n1, locked: true } };
  const { app, store, url } = await startServer({ nodes });
  const ana = connect(url, { uname: "ana" });
  const admin = connect(url, { uname: "admin" });
  await ana.synced();
  await admin.synced();
  await waitFor(() =>
    ana.app.some((m) => m.type === "hello" && m.readOnly === true),
  );
  await waitFor(() =>
    admin.app.some((m) => m.type === "hello" && m.readOnly === false),
  );

  ana.type(0, "Vandalism ");
  admin.type(admin.text.length, " Approved.");
  await waitFor(
    () =>
      store.data.nodes.n1.properties.description ===
      "Look at the numbers. Approved.",
  );
  await sleep(120);
  assert.equal(
    store.data.nodes.n1.properties.description,
    "Look at the numbers. Approved.",
  );
  ana.close();
  admin.close();
  await app.shutdown();
});

test("after a restart a reconnecting browser merges instead of doubling the text", async () => {
  const store = createFakeStore({ nodes: baseNodes, users: baseUsers });
  const first = await startServer({ store });
  const ana = connect(first.url, { uname: "ana" });
  await ana.synced();
  ana.type(0, "Carefully: ");
  await waitFor(() =>
    store.data.nodes.n1.properties.description.startsWith("Carefully: "),
  );
  await first.app.shutdown();
  const keptDoc = ana.doc;
  ana.close();

  // A new instance with the same Firestore; the browser still holds its copy.
  const second = await startServer({ store });
  const again = connect(second.url, { uname: "ana", doc: keptDoc });
  await again.synced();
  await sleep(100);
  assert.equal(again.text.toString(), "Carefully: Look at the numbers.");
  const fresh = connect(second.url, { uname: "bo" });
  await fresh.synced();
  assert.equal(fresh.text.toString(), "Carefully: Look at the numbers.");
  again.close();
  fresh.close();
  await second.app.shutdown();
});

test("a change made outside the editor reaches the open field and is not reverted", async () => {
  const { app, store, url } = await startServer();
  const ana = connect(url);
  await ana.synced();
  store.external("n1", (n) => {
    n.properties!.description = "Look at the numbers carefully.";
  });
  await waitFor(() => ana.text.toString() === "Look at the numbers carefully.");
  ana.type(0, ">> ");
  await waitFor(
    () =>
      store.data.nodes.n1.properties.description ===
      ">> Look at the numbers carefully.",
  );
  ana.close();
  await app.shutdown();
});

test("the server's own saves are not taken for outside changes", async () => {
  const { app, store, url } = await startServer({
    config: { saveDelayMs: 5 },
  });
  const ana = connect(url);
  await ana.synced();
  for (const ch of "abcdefghij") {
    ana.type(ana.text.length, ch);
    await sleep(8);
  }
  const expected = "Look at the numbers.abcdefghij";
  await waitFor(() => store.data.nodes.n1.properties.description === expected);
  await sleep(150);
  assert.equal(ana.text.toString(), expected);
  assert.equal(store.data.nodes.n1.properties.description, expected);
  ana.close();
  await app.shutdown();
});

test("an unused room is closed and saved, and a node is watched once", async () => {
  const { app, store, url } = await startServer();
  const title = connect(url, { property: "title" });
  const description = connect(url, { property: "description" });
  await title.synced();
  await description.synced();
  assert.equal(store.watcherCount(), 1);
  title.close();
  description.close();
  await waitFor(() => app.rooms.stats().rooms === 0);
  assert.equal(store.watcherCount(), 0);
  assert.ok(store.data.states["n1-description"], "Yjs state kept");
  await app.shutdown();
});

test("a shutdown saves what was typed just before it", async () => {
  const { app, store, url } = await startServer({
    config: { saveDelayMs: 10000 },
  });
  const ana = connect(url);
  await ana.synced();
  ana.type(0, "Last words: ");
  await waitFor(() =>
    app.rooms.rooms
      .get("n1-description")!
      .room.text.toString()
      .startsWith("Last"),
  );
  await app.shutdown();
  assert.equal(
    store.data.nodes.n1.properties.description,
    "Last words: Look at the numbers.",
  );
  ana.close();
});

test("structured fields and titles are saved where the app reads them", async () => {
  const nodes = {
    n1: {
      ...baseNodes.n1,
      textValue: { parts: "a comment" },
      properties: { ...baseNodes.n1.properties, parts: [] },
    },
  };
  const { app, store, url } = await startServer({ nodes });
  const parts = connect(url, { property: "parts", structured: true });
  const title = connect(url, { property: "title" });
  await parts.synced();
  await title.synced();
  assert.equal(parts.text.toString(), "a comment");
  parts.type(0, "Note: ");
  title.type(0, "Quickly ");
  await waitFor(
    () => store.data.nodes.n1.textValue.parts === "Note: a comment",
  );
  await waitFor(() => store.data.nodes.n1.title === "Quickly Analyze data");
  assert.deepEqual(store.data.nodes.n1.properties.parts, []);
  parts.close();
  title.close();
  await app.shutdown();
});

test("health reports rooms and connections", async () => {
  const { app, url } = await startServer();
  const ana = connect(url);
  await ana.synced();
  const port = new URL(url).port;
  const res = await fetch(`http://127.0.0.1:${port}/health`);
  const body = (await res.json()) as {
    response: string;
    rooms: number;
    conns: number;
  };
  assert.equal(body.response, "ok");
  assert.equal(body.rooms, 1);
  assert.equal(body.conns, 1);
  ana.close();
  await app.shutdown();
});

test("setText changes only what differs", async () => {
  const { setText } = await import("../lib/text");
  const doc = new Y.Doc();
  const text = doc.getText("t");
  text.insert(0, "hello world");
  const ops: unknown[] = [];
  text.observe((e) => ops.push(e.delta));
  setText(text, "hello brave world", "x");
  assert.equal(text.toString(), "hello brave world");
  assert.deepEqual(ops[0], [{ retain: 6 }, { insert: "brave " }]);
});

test("room names are parsed with or without explicit parameters", async () => {
  const { parseConnectionUrl } = await import("../lib/roomName");
  assert.deepEqual(
    parseConnectionUrl("/ws/abc-my%20notes?type=structured&token=t"),
    {
      name: "abc-my notes",
      nodeId: "abc",
      property: "my notes",
      structured: true,
      token: "t",
      clientId: null,
    },
  );
  const dashed = parseConnectionUrl(
    "/ws/a-b-description?nodeId=a-b&property=description",
  );
  assert.equal(dashed!.nodeId, "a-b");
  assert.equal(dashed!.property, "description");
  assert.equal(
    parseConnectionUrl("/ws/a-b-description?nodeId=zzz&property=description"),
    null,
  );
  assert.equal(parseConnectionUrl("/ws/nodash"), null);
  assert.equal(
    parseConnectionUrl("/ws/a-b-description?clientId=123")?.clientId,
    123,
  );
  assert.equal(
    parseConnectionUrl("/ws/a-b-description?clientId=abc")?.clientId,
    null,
  );
});

test("the reindex request carries the server-only secret", async () => {
  const { createSearchIndex } = await import("../lib/searchIndex");
  let request: { url: string; init: RequestInit } | undefined;
  const index = createSearchIndex({
    appUrl: "https://app.example/",
    getSecret: async () => "s3cret",
    fetchImpl: (async (url: string, init: RequestInit) => {
      request = { url, init };
      return { ok: true, status: 200 };
    }) as typeof fetch,
  });
  assert.ok(index);
  await index!.reindex("n1");
  assert.equal(request!.url, "https://app.example/api/triggerChroma");
  const headers = request!.init.headers as Record<string, string>;
  assert.equal(headers["x-reindex-secret"], "s3cret");
});

test("an outside change is merged with typing not saved yet", async () => {
  const { mergeExternal } = await import("../lib/text");
  const base = "Look at the numbers.";
  const local = "Look at the numbers. Then decide.";
  const remote = "Look carefully at the numbers.";
  assert.equal(
    mergeExternal(base, local, remote),
    "Look carefully at the numbers. Then decide.",
  );
  assert.equal(mergeExternal(base, base, remote), remote);
  assert.equal(mergeExternal(base, local, base), local);
  // both replaced the same letter: theirs wins
  assert.equal(mergeExternal("abc", "aXc", "aYc"), "aYc");
  // An outside deletion starting where the user typed keeps the typing.
  assert.equal(mergeExternal("abc", "aQbc", "ac"), "aQc");
});

test("typing during the first Firestore snapshot is not undone", async () => {
  const store = createFakeStore({ nodes: baseNodes, users: baseUsers });
  // Deliver the first snapshot late, after the typing.
  const watch = store.watchNode;
  store.watchNode = (id, fn) =>
    watch(id, (node) => setTimeout(() => fn(node), 120));
  const { app, url } = await startServer({ store });
  const ana = connect(url);
  await ana.synced();
  ana.type(0, "Typed early: ");
  await sleep(250);
  assert.equal(ana.text.toString(), "Typed early: Look at the numbers.");
  await waitFor(
    () =>
      store.data.nodes.n1.properties.description ===
      "Typed early: Look at the numbers.",
  );
  ana.close();
  await app.shutdown();
});

test("someone arriving while a room is being saved and dropped gets the last text", async () => {
  const store = createFakeStore({
    nodes: baseNodes,
    users: baseUsers,
    delayMs: 120,
  });
  const { app, url } = await startServer({
    store,
    config: { saveDelayMs: 10000, evictAfterMs: 20 },
  });
  const ana = connect(url, { uname: "ana" });
  await ana.synced();
  ana.type(0, "Final: ");
  await waitFor(() =>
    app.rooms.rooms
      .get("n1-description")!
      .room.text.toString()
      .startsWith("Final: "),
  );
  ana.close();
  // The room is now closing: its save is still on its way to Firestore.
  await waitFor(
    () => !!app.rooms.rooms.get("n1-description")!.closing,
  );
  const bo = connect(url, { uname: "bo" });
  await bo.synced();
  assert.equal(bo.text.toString(), "Final: Look at the numbers.");
  bo.close();
  await app.shutdown();
});
