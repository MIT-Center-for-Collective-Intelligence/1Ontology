import {
  outlineChildIds,
  outlineLevel,
} from "../../../src/lib/outline/outlineLevel";
import { toOutlineChildren } from "../../../src/lib/outline/fetchOutline";
import { buildOneLevelFromSpecializations } from "../../../src/lib/utils/loadOutlineFromPathIds";

jest.mock("../../../src/lib/firestoreClient/auth", () => ({
  getIdToken: jest.fn(),
}));

const doc = (id: string, over: Record<string, any> = {}) => ({
  id,
  title: `Title ${id}`,
  nodeType: "activity",
  appName: "app",
  deleted: false,
  specializations: [],
  properties: { description: "long text the outline never shows" },
  ...over,
});

const parent = doc("p", {
  specializations: [
    { collectionName: "main", nodes: [{ id: "a", title: "A" }, { id: "b" }] },
    { collectionName: "Repair", nodes: [{ id: "r1", extra: "x" }] },
    { collectionName: "unclassified", nodes: [{ id: "u1" }, { id: "u2" }] },
  ],
});
const children = {
  a: doc("a", {
    specializations: [
      { collectionName: "main", nodes: [{ id: "a1" }, { id: "a2" }] },
    ],
  }),
  b: doc("b", { oNetTask: true }),
  r1: doc("r1"),
};

describe("a level of the outline, as the server sends it", () => {
  it("lists the children of every collection but the unclassified one", () => {
    expect(outlineChildIds(parent)).toEqual(["a", "b", "r1"]);
    expect(outlineChildIds(doc("bucket", { unclassified: true, ...parent }))).toEqual([]);
  });

  it("keeps only what the rows are built from", () => {
    const level = outlineLevel(parent, children, "app");
    expect(level.node).toEqual({
      id: "p",
      title: "Title p",
      nodeType: "activity",
      specializations: [
        { collectionName: "main", nodes: [{ id: "a", title: "A" }, { id: "b" }] },
        { collectionName: "Repair", nodes: [{ id: "r1" }] },
        { collectionName: "unclassified", nodes: [] },
      ],
    });
    expect(level.children).toEqual([
      { id: "a", title: "Title a", nodeType: "activity", childCount: 2 },
      {
        id: "b",
        title: "Title b",
        nodeType: "activity",
        oNetTask: true,
        childCount: 0,
      },
      { id: "r1", title: "Title r1", nodeType: "activity", childCount: 0 },
    ]);
  });

  it("leaves out deleted children and those of another ontology", () => {
    const level = outlineLevel(
      parent,
      { ...children, a: doc("a", { deleted: true }), b: doc("b", { appName: "other" }) },
      "app",
    );
    expect(level.node.specializations[0].nodes).toEqual([]);
    expect(level.children.map((c) => c.id)).toEqual(["r1"]);
  });

  it("keeps a child that could not be read, for its placeholder row", () => {
    const { a, ...rest } = children;
    void a;
    const level = outlineLevel(parent, rest, "app");
    expect(level.node.specializations[0].nodes.map((l) => l.id)).toEqual([
      "a",
      "b",
    ]);
    expect(level.children.map((c) => c.id)).toEqual(["b", "r1"]);
  });

  it("builds the same rows as the documents themselves", () => {
    const withoutBucket = {
      ...parent,
      specializations: parent.specializations.map((c: any) =>
        c.collectionName === "unclassified" ? { ...c, nodes: [] } : c,
      ),
    };
    const fromDocs = buildOneLevelFromSpecializations(
      withoutBucket as any,
      "root-p",
      children as any,
    );
    const { full, childDocs } = toOutlineChildren(
      outlineLevel(parent, children, "app"),
    );
    const fromServer = buildOneLevelFromSpecializations(
      full,
      "root-p",
      childDocs,
    );
    expect(fromServer).toEqual(fromDocs);
    // A lazy row carries its count, for the graph.
    expect(fromServer.find((row) => row.nodeId === "a")).toMatchObject({
      outlineSpineOnly: true,
      childCount: 2,
    });
  });
});
