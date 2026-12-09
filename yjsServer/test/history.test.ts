import { test, after } from "node:test";
import assert from "node:assert/strict";

import {
  startServer,
  connect,
  waitFor,
  sleep,
  baseNodes,
  baseUsers,
  cleanup,
} from "./harness";
import type { FakeStore } from "./fakeStore";
import type { ChangeLog } from "../lib/types";

after(cleanup);

const logsBy = (store: FakeStore, uname: string): ChangeLog[] =>
  store.data.logs.filter((l) => l.modifiedBy === uname);

test("two people editing together each get a log with only their own change", async () => {
  const { app, store, url } = await startServer();
  const ana = connect(url, { uname: "ana" });
  const bo = connect(url, { uname: "bo" });
  await ana.synced();
  await bo.synced();

  ana.type(0, "First, "); // ana adds at the start
  await waitFor(() => bo.text.toString().startsWith("First, "));
  bo.type(bo.text.length, " Then decide."); // bo adds at the end
  await waitFor(() => ana.text.toString().endsWith("Then decide."));
  ana.blur();
  bo.blur();
  await waitFor(() => store.data.logs.length === 2);

  const [anaLog] = logsBy(store, "ana");
  const [boLog] = logsBy(store, "bo");
  // Ana's session began first: Bo's sentence, typed during it, is not hers.
  assert.equal(anaLog!.previousValue, "Look at the numbers.");
  assert.equal(anaLog!.newValue, "First, Look at the numbers.");
  // Bo's session began after Ana's words were there: they are in both
  // his values, and only his sentence differs.
  assert.equal(boLog!.previousValue, "First, Look at the numbers.");
  assert.equal(boLog!.newValue, "First, Look at the numbers. Then decide.");
  assert.deepEqual(anaLog!.collaborators, ["bo"]);
  assert.deepEqual(boLog!.collaborators, ["ana"]);
  for (const log of [anaLog!, boLog!]) {
    assert.equal(log.nodeId, "n1");
    assert.equal(log.modifiedProperty, "description");
    assert.equal(log.changeType, "change text");
    assert.equal(log.fullNode?.title, "Analyze data");
  }
  assert.deepEqual(store.data.contributions.map((c) => c.uname).sort(), [
    "ana",
    "bo",
  ]);
  ana.close();
  bo.close();
  await app.shutdown();
});

test("a deletion is credited to whoever deleted it", async () => {
  const { app, store, url } = await startServer();
  const ana = connect(url, { uname: "ana" });
  const bo = connect(url, { uname: "bo" });
  await ana.synced();
  await bo.synced();
  bo.erase(0, "Look at ".length); // bo deletes the first words
  await waitFor(() => ana.text.toString() === "the numbers.");
  ana.type(ana.text.length, "!");
  await waitFor(() => bo.text.toString() === "the numbers.!");
  bo.blur();
  ana.blur();
  await waitFor(() => store.data.logs.length === 2);
  const [boLog] = logsBy(store, "bo");
  const [anaLog] = logsBy(store, "ana");
  assert.equal(boLog!.previousValue, "Look at the numbers.");
  assert.equal(boLog!.newValue, "the numbers.");
  // Ana started after Bo's deletion; her log holds only her "!", and Bo's
  // only his deletion.
  assert.equal(anaLog!.previousValue, "the numbers.");
  assert.equal(anaLog!.newValue, "the numbers.!");
  ana.close();
  bo.close();
  await app.shutdown();
});

test("a session ends after a pause, on disconnect, and on shutdown", async () => {
  const { app, store, url } = await startServer({
    config: { sessionIdleMs: 150 },
  });
  const ana = connect(url, { uname: "ana" });
  await ana.synced();
  ana.type(0, "A ");
  await waitFor(() => logsBy(store, "ana").length === 1, { message: "idle" });

  const bo = connect(url, { uname: "bo" });
  await bo.synced();
  bo.type(0, "B ");
  await sleep(30);
  bo.close();
  await waitFor(() => logsBy(store, "bo").length === 1, {
    message: "disconnect",
  });

  const admin = connect(url, { uname: "admin" });
  await admin.synced();
  admin.type(0, "C ");
  await waitFor(
    () => !!app.rooms.rooms.get("n1-description")!.room.history.sessions.has("admin"),
  );
  await app.shutdown();
  assert.equal(logsBy(store, "admin").length, 1, "shutdown");
  assert.equal(
    logsBy(store, "admin")[0]!.newValue,
    "C B A Look at the numbers.",
  );
  ana.close();
  admin.close();
});

test("no log when the field ends as it started, or for read-only viewers", async () => {
  const nodes = { n1: { ...baseNodes.n1, locked: true } };
  const { app, store, url } = await startServer({ nodes });
  const ana = connect(url, { uname: "ana" }); // read-only: locked
  const admin = connect(url, { uname: "admin" }); // may edit
  await ana.synced();
  await admin.synced();
  ana.type(0, "Nope ");
  admin.type(0, "xyz");
  await waitFor(() => ana.text.toString().includes("xyz"));
  admin.erase(0, 3);
  await waitFor(() => admin.text.toString() === "Look at the numbers.");
  admin.blur();
  ana.blur();
  await sleep(100);
  assert.equal(store.data.logs.length, 0);
  ana.close();
  admin.close();
  await app.shutdown();
});

test("accounts listed in noCreditUsers get a log but no contribution", async () => {
  const users = {
    ...baseUsers,
    noCredit: {
      uname: "noCredit",
      userId: "uid-noCredit",
      fName: "N",
      lName: "C",
    },
  };
  const config = { noCreditUsers: ["noCredit"] };
  const { app, store, url } = await startServer({ users, config });
  const user = connect(url, { uname: "noCredit" });
  await user.synced();
  user.type(0, "Edited: ");
  user.blur();
  await waitFor(() => store.data.logs.length === 1);
  assert.equal(store.data.logs[0]!.modifiedBy, "noCredit");
  assert.equal(store.data.contributions.length, 0);
  user.close();
  await app.shutdown();
});

test("titles and descriptions are reindexed for search, other fields are not", async () => {
  const reindexed: string[] = [];
  const searchIndex = {
    reindex: async (id: string) => {
      reindexed.push(id);
    },
  };
  const nodes = {
    n1: {
      ...baseNodes.n1,
      properties: { ...baseNodes.n1.properties, notes: "x" },
    },
  };
  const { app, store, url } = await startServer({ nodes, searchIndex });
  const title = connect(url, { property: "title" });
  const notes = connect(url, { property: "notes" });
  await title.synced();
  await notes.synced();
  title.type(0, "Quickly ");
  notes.type(0, "y");
  title.blur();
  notes.blur();
  await waitFor(() => store.data.logs.length === 2);
  await waitFor(() => reindexed.length === 1);
  await sleep(50);
  assert.deepEqual(reindexed, ["n1"]);
  title.close();
  notes.close();
  await app.shutdown();
});
