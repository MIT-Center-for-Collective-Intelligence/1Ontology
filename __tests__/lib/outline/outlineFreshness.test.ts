import { withLiveTitles } from "../../../src/lib/outline/liveTitles";
import { outlineRowNeedsRead } from "../../../src/lib/outline/refresh";
import { listedChildrenKey } from "../../../src/lib/utils/loadOutlineFromPathIds";
import { UNCLASSIFIED_COLLECTION } from "../../../src/lib/CONSTANTS";
import type { INode, TreeData } from "../../../src/types/INode";

const row = (
  id: string,
  nodeId: string,
  name: string,
  children?: TreeData[],
  rest: Partial<TreeData> = {},
): TreeData => ({ id, nodeId, name, nodeType: "activity", children, ...rest });

describe("withLiveTitles", () => {
  const tree = [
    row("act", "act", "Act", [
      row("act-how", "act", "[Act how?]", [row("act-how-m", "m", "Modify")], {
        category: true,
      }),
      row("act-x", "x", "…"),
    ]),
  ];

  it("renames every row of a node to its live title", () => {
    const titles: Record<string, string> = { m: "Change", x: "Exchange" };
    const next = withLiveTitles(tree, (id) => titles[id]);
    expect(next[0].children![0].children![0].name).toBe("Change");
    // A row whose child was not read yet gets its title too.
    expect(next[0].children![1].name).toBe("Exchange");
  });

  it("leaves collection rows and rows without a live title as they are", () => {
    const next = withLiveTitles(tree, (id) =>
      id === "act" ? "Do" : undefined,
    );
    expect(next[0].name).toBe("Do");
    expect(next[0].children![0].name).toBe("[Act how?]");
  });

  it("gives back the same tree and rows when nothing is renamed", () => {
    const same = withLiveTitles(
      tree,
      (id) => ({ act: "Act", m: "Modify" })[id],
    );
    expect(same).toBe(tree);
    const one = withLiveTitles(tree, (id) =>
      id === "m" ? "Change" : undefined,
    );
    // Only the rows on the way to the renamed one are new.
    expect(one[0].children![1]).toBe(tree[0].children![1]);
  });
});

describe("listedChildrenKey", () => {
  const node = (specializations: any[]) => ({ specializations }) as INode;

  it("changes when a child is swapped, reordered or moved, not only added", () => {
    const base = listedChildrenKey(
      node([{ collectionName: "main", nodes: [{ id: "a" }, { id: "b" }] }]),
    );
    const swapped = listedChildrenKey(
      node([{ collectionName: "main", nodes: [{ id: "a" }, { id: "c" }] }]),
    );
    const reordered = listedChildrenKey(
      node([{ collectionName: "main", nodes: [{ id: "b" }, { id: "a" }] }]),
    );
    const moved = listedChildrenKey(
      node([
        { collectionName: "main", nodes: [{ id: "a" }] },
        { collectionName: "how", nodes: [{ id: "b" }] },
      ]),
    );
    expect(new Set([base, swapped, reordered, moved].map(String)).size).toBe(4);
  });

  it("counts the unclassified collection without listing it", () => {
    const key = listedChildrenKey(
      node([
        {
          collectionName: UNCLASSIFIED_COLLECTION,
          nodes: Array.from({ length: 5000 }, (_, i) => ({ id: `u${i}` })),
        },
      ]),
    );
    expect(key).toEqual([`${UNCLASSIFIED_COLLECTION}#5000`]);
  });
});

describe("outlineRowNeedsRead", () => {
  const at = { now: 100_000, ttlMs: 60_000, onPath: false };

  it("reads a loaded row again once its children are a TTL old", () => {
    expect(outlineRowNeedsRead({}, { ...at, readAt: 40_000 })).toBe(true);
    expect(outlineRowNeedsRead({}, { ...at, readAt: 40_001 })).toBe(false);
    // Never read, as far as the page knows.
    expect(outlineRowNeedsRead({}, { ...at, readAt: undefined })).toBe(true);
  });

  it("leaves lazy rows, collections and the path to the open node", () => {
    const old = { ...at, readAt: 0 };
    expect(outlineRowNeedsRead({ outlineLoadChildren: true }, old)).toBe(false);
    expect(outlineRowNeedsRead({ outlineSpineOnly: true }, old)).toBe(false);
    expect(outlineRowNeedsRead({ category: true }, old)).toBe(false);
    expect(outlineRowNeedsRead({ isCategory: true }, old)).toBe(false);
    expect(outlineRowNeedsRead({}, { ...old, onPath: true })).toBe(false);
  });
});
