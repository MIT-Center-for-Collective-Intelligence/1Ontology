jest.mock("firebase/firestore", () => ({
  collection: jest.fn(),
  documentId: jest.fn(),
  getDocs: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
}));

import { resolvePathIds } from "../../../src/lib/utils/loadOutlineFromPathIds";

const node = (id: string, over: any = {}): any => ({
  id,
  title: id,
  generalizations: [],
  specializations: [],
  ...over,
});

/** Reads nodes from a map, and keeps the order they were asked for. */
const reader = (nodes: Record<string, any>) => {
  const asked: string[] = [];
  const fetchNode = async (id: string) => {
    asked.push(id);
    return nodes[id] ?? null;
  };
  return { asked, fetchNode };
};

describe("finding a node's path in the outline", () => {
  it("uses the node's own stored path", async () => {
    const { asked, fetchNode } = reader({});
    const res = await resolvePathIds(
      node("c", { pathIds: ["root", "p", "c"], primaryParentId: "p" }),
      fetchNode,
    );
    expect(res.pathIds).toEqual(["root", "p", "c"]);
    expect(asked).toEqual([]);
  });

  it("stops at the first parent that knows its path, instead of reading every level", async () => {
    // a skill's temporary node: only its parent is known
    const { asked, fetchNode } = reader({
      p: node("p", {
        pathIds: ["root", "a", "b", "p"],
        primaryParentId: "b",
      }),
    });
    const res = await resolvePathIds(
      node("skill_1", { primaryParentId: "p" }),
      fetchNode,
    );
    expect(res.pathIds).toEqual(["root", "a", "b", "p", "skill_1"]);
    expect(asked).toEqual(["p"]);
  });

  it("walks on past a parent whose stored path cannot be trusted", async () => {
    const { asked, fetchNode } = reader({
      // stale: just itself, though it has a parent
      p: node("p", { pathIds: ["p"], primaryParentId: "g" }),
      // does not end at itself
      g: node("g", { pathIds: ["root", "x"], primaryParentId: "root" }),
      root: node("root", { root: true, pathIds: ["root"] }),
    });
    const res = await resolvePathIds(
      node("c", { primaryParentId: "p" }),
      fetchNode,
    );
    expect(res.pathIds).toEqual(["root", "g", "p", "c"]);
    expect(asked).toEqual(["p", "g", "root"]);
  });

  it("does not take a stored path that loops back through the node", async () => {
    const { fetchNode } = reader({
      p: node("p", { pathIds: ["c", "p"], primaryParentId: "c" }),
    });
    const res = await resolvePathIds(
      node("c", { primaryParentId: "p" }),
      fetchNode,
    );
    expect(res.pathIds).toEqual(["p", "c"]);
  });
});
