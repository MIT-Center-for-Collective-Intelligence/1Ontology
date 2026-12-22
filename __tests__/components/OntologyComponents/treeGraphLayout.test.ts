import { TreeData } from "../../../src/types/INode";
import {
  ancestorKeys,
  layoutTreeGraph,
  moreNodeKey,
  subtreeKeys,
  openPathKeys,
  treeNodeKey,
} from "../../../src/components/OntologyComponents/treeGraphLayout";

const node = (
  id: string,
  name: string,
  children?: TreeData[],
  rest: Partial<TreeData> = {},
): TreeData =>
  ({
    id,
    nodeId: id,
    name,
    nodeType: "activity",
    children,
    ...rest,
  }) as TreeData;

const tree = [
  node("root", "Root", [
    node("a", "A", [node("a1", "A1"), node("a2", "A2")]),
    node("b", "B"),
  ]),
];

// Seven pixels per character, so widths can be checked by hand.
const measure = (text: string) => Array.from(text).length * 7;

describe("the tree graph's layout", () => {
  it("places each depth in its own column and centres parents over children", () => {
    const layout = layoutTreeGraph({
      treeData: tree,
      expandedNodes: new Set(["root", "a"]),
      measureText: measure,
    });
    const at = Object.fromEntries(layout.nodes.map((n) => [n.key, n]));

    expect(at.root).toMatchObject({
      depth: 0,
      x: 0,
      width: 58,
      height: 36,
      y: 62.5,
      isExpanded: true,
      childCount: 2,
      parentKey: null,
    });
    expect(at.a).toMatchObject({
      depth: 1,
      x: 102,
      width: 40,
      y: 25,
      parentKey: "root",
      childCount: 2,
    });
    expect(at.b).toMatchObject({
      depth: 1,
      x: 102,
      width: 40,
      y: 100,
      parentKey: "root",
      childCount: 0,
    });
    expect(at.a1).toMatchObject({ depth: 2, x: 186, width: 44, y: 0 });
    expect(at.a2).toMatchObject({ depth: 2, x: 186, width: 44, y: 50 });

    expect(layout.edges.map((e) => e.id)).toEqual([
      "root->a",
      "a->a1",
      "a->a2",
      "root->b",
    ]);
    expect(layout.width).toBe(230);
    expect(layout.height).toBe(136);
    expect(layout.centers.get("a")).toEqual({ x: 122, y: 43 });
    expect(layout.centers.get("a1")).toEqual({ x: 208, y: 18 });
  });

  it("leaves out the children of closed nodes and counts them", () => {
    const layout = layoutTreeGraph({
      treeData: tree,
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    expect(layout.nodes.map((n) => n.key).sort()).toEqual(["a", "b", "root"]);
    expect(layout.edges.map((e) => e.id)).toEqual(["root->a", "root->b"]);
    const a = layout.nodes.find((n) => n.key === "a")!;
    expect(a).toMatchObject({
      isExpanded: false,
      hasChildren: true,
      childCount: 2,
    });
  });

  it("wraps long names, gives the depth the width of its widest node and stacks roots", () => {
    const layout = layoutTreeGraph({
      treeData: [node("wide", "Alpha Beta Gamma"), node("second", "Second")],
      expandedNodes: new Set(["wide"]),
      maxLabelChars: 10,
      measureText: measure,
    });
    const at = Object.fromEntries(layout.nodes.map((n) => [n.key, n]));
    expect(at.wide).toMatchObject({
      lines: ["Alpha Beta", "Gamma"],
      width: 100,
      height: 54,
    });
    expect(at.second).toMatchObject({ x: 0, y: 68, width: 72 });
    expect(layout.width).toBe(100);
    expect(layout.height).toBe(104);
  });

  it("gives every node at a depth the widest width there", () => {
    const layout = layoutTreeGraph({
      treeData: [
        node("root", "Root", [node("long", "Longer name"), node("short", "S")]),
      ],
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    const at = Object.fromEntries(layout.nodes.map((n) => [n.key, n]));
    expect(at.long.x).toBe(at.short.x);
    expect(at.long.width).toBe(107);
    expect(at.short.width).toBe(40);
  });

  it("keeps a parent as tall as its box even with one short child", () => {
    const layout = layoutTreeGraph({
      treeData: [
        node("root", "A very long name for the root", [node("only", "One")]),
      ],
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    const at = Object.fromEntries(layout.nodes.map((n) => [n.key, n]));
    expect(at.root.height).toBe(36);
    expect(at.root.width).toBe(233);
    expect(at.only.y).toBe(0);
  });

  it("links every visible node to its category parent", () => {
    const layout = layoutTreeGraph({
      treeData: [
        node("act", "Act", [
          node("what", "[Act on what?]", [node("think", "Think")], {
            category: true,
          }),
        ]),
      ],
      expandedNodes: new Set(["act", "what"]),
      measureText: measure,
    });
    expect(layout.edges.map((e) => e.id)).toEqual(["act->what", "what->think"]);
    expect(layout.nodes.find((n) => n.key === "what")).toMatchObject({
      isCategory: true,
      parentKey: "act",
    });
  });

  it("marks a lazy row as needing its children loaded", () => {
    const lazy = node("create", "Create", [], { outlineLoadChildren: true });
    const layout = layoutTreeGraph({
      treeData: [node("root", "Root", [lazy])],
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    expect(layout.nodes.find((n) => n.key === "create")).toMatchObject({
      nodeId: "create",
      needsLoad: true,
      outlineLoadChildren: true,
      isExpanded: false,
    });
    expect(layout.nodes.find((n) => n.key === "root")).toMatchObject({
      needsLoad: false,
    });
  });

  it("takes the child count of a row whose children are not loaded", () => {
    const layout = layoutTreeGraph({
      treeData: [node("root", "Root", [node("create", "Create")])],
      expandedNodes: new Set(["root"]),
      measureText: measure,
      childCountFor: (row) => (row.nodeId === "create" ? 2 : undefined),
    });
    expect(layout.nodes.find((n) => n.key === "create")).toMatchObject({
      isExpanded: false,
      hasChildren: true,
      childCount: 2,
    });
  });

  it("uses a category's own id as its key and keeps categories in the path", () => {
    const category = node("collection", "Group", [node("child", "Child")], {
      category: true,
    });
    expect(treeNodeKey(category)).toBe("collection");
    expect(ancestorKeys([category], "child")).toEqual(["collection"]);
    expect(ancestorKeys([category], "missing")).toEqual([]);

    const layout = layoutTreeGraph({
      treeData: [category],
      expandedNodes: new Set(["collection"]),
      measureText: measure,
    });
    expect(layout.nodes.map((n) => n.key)).toEqual(["collection", "child"]);
    expect(openPathKeys(layout.nodes, "child")).toEqual(
      new Set(["collection", "child"]),
    );
    expect(openPathKeys(layout.nodes, "not-shown")).toEqual(new Set());
  });

  it("returns nothing for an empty graph", () => {
    expect(layoutTreeGraph({ treeData: [], expandedNodes: new Set() })).toEqual(
      {
        nodes: [],
        edges: [],
        centers: new Map(),
        width: 0,
        height: 0,
      },
    );
  });
  const big = (count: number) =>
    node(
      "root",
      "Root",
      Array.from({ length: count }, (_, i) => node(`c${i}`, `C${i}`)),
    );
  const childKeys = (layout: ReturnType<typeof layoutTreeGraph>) =>
    layout.nodes.filter((n) => n.parentKey === "root").map((n) => n.key);

  it("shows a big node's first children and a \"more\" node for the rest", () => {
    const layout = layoutTreeGraph({
      treeData: [big(30)],
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    const keys = childKeys(layout);
    expect(keys).toHaveLength(21);
    expect(keys.slice(0, 20)).toEqual(
      Array.from({ length: 20 }, (_, i) => `c${i}`),
    );
    const more = layout.nodes.find((n) => n.key === moreNodeKey("root"))!;
    expect(more).toMatchObject({
      isMore: true,
      hiddenCount: 10,
      title: "10 more",
      hasChildren: false,
    });
    // Below the last child shown, linked to the parent.
    const last = layout.nodes.find((n) => n.key === "c19")!;
    expect(more.y).toBeGreaterThan(last.y);
    expect(layout.edges.map((e) => e.id)).toContain(`root->${more.key}`);
  });

  it("shows every child when only a few would be hidden", () => {
    const layout = layoutTreeGraph({
      treeData: [big(24)],
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    expect(childKeys(layout)).toHaveLength(24);
    expect(layout.nodes.some((n) => n.isMore)).toBe(false);
  });

  it("shows as many children as it is asked to", () => {
    const layout = layoutTreeGraph({
      treeData: [big(60)],
      expandedNodes: new Set(["root"]),
      measureText: measure,
      shownChildren: new Map([["root", 40]]),
    });
    expect(childKeys(layout)).toHaveLength(41);
    expect(
      layout.nodes.find((n) => n.key === moreNodeKey("root"))?.hiddenCount,
    ).toBe(20);
  });

  it("shows a pinned child past the limit", () => {
    const layout = layoutTreeGraph({
      treeData: [big(30)],
      expandedNodes: new Set(["root"]),
      measureText: measure,
      pinnedKeys: new Set(["c27"]),
    });
    expect(childKeys(layout)).toContain("c27");
    expect(
      layout.nodes.find((n) => n.key === moreNodeKey("root"))?.hiddenCount,
    ).toBe(9);
  });

  it("counts a lazy row from what it lists, even with its path child loaded", () => {
    const spine = node("spine", "Spine", [node("next", "Next")], {
      outlineSpineOnly: true,
      childCount: 4,
    });
    const leafLike = node("plain", "Plain", undefined, { childCount: 4 });
    const layout = layoutTreeGraph({
      treeData: [node("root", "Root", [spine, leafLike])],
      expandedNodes: new Set(["root"]),
      measureText: measure,
    });
    expect(layout.nodes.find((n) => n.key === "spine")).toMatchObject({
      childCount: 4,
      hasChildren: true,
    });
    // A loaded row counts its rows: its own count is only for lazy rows.
    expect(layout.nodes.find((n) => n.key === "plain")).toMatchObject({
      childCount: 0,
      hasChildren: false,
    });
  });

  it("lists a node and everything shown under it", () => {
    const layout = layoutTreeGraph({
      treeData: tree,
      expandedNodes: new Set(["root", "a"]),
      measureText: measure,
    });
    expect([...subtreeKeys(layout.nodes, "a")].sort()).toEqual([
      "a",
      "a1",
      "a2",
    ]);
  });
});
