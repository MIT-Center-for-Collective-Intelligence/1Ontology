import { test, after } from "node:test";
import assert from "node:assert/strict";

import { startServer, connect, waitFor, sleep, cleanup } from "./harness";
import { planInheritanceBreak } from "../lib/inheritance";

after(cleanup);

/** A parent whose description its child inherits; the child's own copy is stale. */
const family = (): Record<string, any> => ({
  parent: {
    title: "Analyze",
    properties: { description: "Study it." },
    inheritance: {
      description: {
        ref: null,
        inheritanceType: "inheritUnlessAlreadyOverRidden",
      },
    },
    specializations: [{ collectionName: "main", nodes: [{ id: "child" }] }],
  },
  child: {
    title: "Analyze data",
    properties: { description: "stale copy" },
    inheritance: {
      description: {
        ref: "parent",
        title: "Analyze",
        inheritanceType: "inheritUnlessAlreadyOverRidden",
      },
    },
    specializations: [
      { collectionName: "main", nodes: [{ id: "grandchild" }] },
    ],
  },
  grandchild: {
    title: "Analyze sales data",
    properties: { description: "stale copy" },
    inheritance: {
      description: {
        ref: "parent",
        title: "Analyze",
        inheritanceType: "inheritUnlessAlreadyOverRidden",
      },
    },
    specializations: [],
  },
});

test("an inherited field shows its source's text and follows its edits", async () => {
  const { app, store, url } = await startServer({ nodes: family() });
  const child = connect(url, { nodeId: "child", uname: "ana" });
  await child.synced();
  assert.equal(child.text.toString(), "Study it.");

  const parent = connect(url, { nodeId: "parent", uname: "bo" });
  await parent.synced();
  parent.type(parent.text.length, " Carefully.");
  await waitFor(() => child.text.toString() === "Study it. Carefully.");
  await sleep(100);
  // The child's own field is not written while it inherits.
  assert.equal(store.data.nodes.child.properties.description, "stale copy");
  assert.equal(
    store.data.nodes.parent.properties.description,
    "Study it. Carefully.",
  );
  child.close();
  parent.close();
  await app.shutdown();
});

test("typing in an inherited field breaks the inheritance and keeps the text", async () => {
  const { app, store, url } = await startServer({ nodes: family() });
  const child = connect(url, { nodeId: "child", uname: "ana" });
  const parent = connect(url, { nodeId: "parent", uname: "bo" });
  await child.synced();
  await parent.synced();

  child.type(child.text.length, " With charts.");
  await waitFor(() => store.data.breaks.length === 1);
  await waitFor(
    () =>
      store.data.nodes.child.properties.description ===
      "Study it. With charts.",
  );
  assert.equal(store.data.nodes.child.inheritance.description.ref, null);
  assert.equal(store.data.nodes.child.inheritance.description.title, "");
  // The grandchild inherited through the child: it now inherits from it.
  assert.equal(
    store.data.nodes.grandchild.inheritance.description.ref,
    "child",
  );
  assert.equal(
    store.data.nodes.grandchild.inheritance.description.title,
    "Analyze data",
  );

  // The parent's later edits no longer reach the child.
  parent.type(0, "Please ");
  await waitFor(
    () => store.data.nodes.parent.properties.description === "Please Study it.",
  );
  await sleep(100);
  assert.equal(child.text.toString(), "Study it. With charts.");
  child.close();
  parent.close();
  await app.shutdown();
});

test("typing while disconnected in an inherited field keeps it and breaks the inheritance", async () => {
  const { app, store, url } = await startServer({ nodes: family() });
  const child = connect(url, { nodeId: "child", uname: "ana" });
  await child.synced();
  assert.equal(child.text.toString(), "Study it.");

  // The browser loses its connection and the user keeps typing.
  child.provider.disconnect();
  child.type(child.text.length, " Offline.");
  await sleep(50);
  // On reconnecting, y-websocket sends that typing as one catch-up update.
  child.provider.connect();
  await child.synced();
  await waitFor(() => store.data.breaks.length === 1);
  await waitFor(
    () =>
      store.data.nodes.child.properties.description ===
      "Study it. Offline.",
  );
  assert.equal(store.data.nodes.child.inheritance.description.ref, null);
  child.close();
  await app.shutdown();
});

test("inheritance set again elsewhere makes the field follow its source", async () => {
  const nodes = family();
  nodes.child.inheritance.description.ref = null;
  nodes.child.properties.description = "Its own words.";
  const { app, store, url } = await startServer({ nodes });
  const child = connect(url, { nodeId: "child", uname: "ana" });
  await child.synced();
  assert.equal(child.text.toString(), "Its own words.");
  store.external("child", (n) => {
    n.inheritance!.description!.ref = "parent";
  });
  await waitFor(() => child.text.toString() === "Study it.");
  child.close();
  await app.shutdown();
});

test("fields that inherit from each other in a loop still open", async () => {
  const nodes = {
    a: {
      title: "A",
      properties: { description: "a text" },
      inheritance: { description: { ref: "b" } },
      specializations: [],
    },
    b: {
      title: "B",
      properties: { description: "b text" },
      inheritance: { description: { ref: "a" } },
      specializations: [],
    },
  };
  const { app, url } = await startServer({ nodes });
  const a = connect(url, { nodeId: "a" });
  await a.synced();
  assert.ok(["a text", "b text"].includes(a.text.toString()));
  a.close();
  await app.shutdown();
});

test("breaking inheritance re-points the specializations as the app does", async () => {
  const nodes: Record<string, any> = {
    x: {
      title: "X",
      inheritance: {
        description: {
          ref: "root",
          inheritanceType: "inheritUnlessAlreadyOverRidden",
        },
      },
      specializations: [
        { nodes: [{ id: "inherits" }, { id: "own" }, { id: "always" }] },
      ],
    },
    inherits: {
      inheritance: {
        description: { ref: "root", inheritanceType: "neverInherit" },
      },
      specializations: [{ nodes: [{ id: "deep" }] }],
    },
    own: {
      inheritance: { description: { ref: null } },
      specializations: [{ nodes: [{ id: "under-own" }] }],
    },
    always: {
      inheritance: { description: { ref: "root" } },
      specializations: [],
    },
    deep: {
      inheritance: { description: { ref: "root" } },
      specializations: [],
    },
    "under-own": {
      inheritance: { description: { ref: "root" } },
      specializations: [],
    },
  };
  const getNode = async (id: string) => nodes[id] || null;
  const writes = await planInheritanceBreak({
    nodeId: "x",
    property: "description",
    getNode,
  });
  assert.deepEqual(writes, [
    { nodeId: "x", ref: null, title: "" },
    { nodeId: "inherits", ref: "x", title: "X" },
    { nodeId: "always", ref: "x", title: "X" },
  ]);
  // "inherits" has neverInherit for its own specializations: "deep" is left.
  // "own" does not inherit, so neither it nor what is under it changes.

  nodes.x.inheritance.description.inheritanceType = "alwaysInherit";
  const always = await planInheritanceBreak({
    nodeId: "x",
    property: "description",
    getNode,
  });
  assert.deepEqual(
    always.map((w) => w.nodeId),
    ["x", "inherits", "own", "under-own", "always"],
  );
});
