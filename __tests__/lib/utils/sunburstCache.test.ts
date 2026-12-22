import { ExpiringCache } from "../../../src/lib/utils/expiringCache";
import { toBurstSource } from "../../../src/lib/utils/sunburstSource";
import { UNCLASSIFIED_COLLECTION } from "../../../src/lib/CONSTANTS";
import type { INode } from "../../../src/types/INode";

describe("ExpiringCache", () => {
  const clock = () => {
    let t = 1_000;
    return { now: () => t, advance: (ms: number) => (t += ms) };
  };

  it("gives a value until it expires, then nothing", () => {
    const time = clock();
    const cache = new ExpiringCache<string>(60_000, 10, time.now);
    cache.set("a", "first");
    time.advance(59_999);
    expect(cache.get("a")).toBe("first");
    time.advance(1);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("starts the time again when a value is written again", () => {
    const time = clock();
    const cache = new ExpiringCache<string>(60_000, 10, time.now);
    cache.set("a", "first");
    time.advance(50_000);
    cache.set("a", "second");
    time.advance(50_000);
    expect(cache.get("a")).toBe("second");
  });

  it("keeps at most maxEntries, dropping those written longest ago", () => {
    const cache = new ExpiringCache<number>(60_000, 3);
    for (const [i, key] of ["a", "b", "c", "d"].entries()) cache.set(key, i);
    expect(cache.size).toBe(3);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("d")).toBe(3);
    // Written again, "b" is the newest; "c" goes next.
    cache.set("b", 9);
    cache.set("e", 4);
    expect(cache.get("c")).toBeUndefined();
    expect(cache.get("b")).toBe(9);
  });
});

describe("toBurstSource", () => {
  const node = {
    id: "n",
    title: "Create",
    unclassified: false,
    specializations: [
      {
        collectionName: "main",
        nodes: [{ id: "c1", title: "Create Art" }, { id: "" }],
      },
      {
        collectionName: UNCLASSIFIED_COLLECTION,
        nodes: Array.from({ length: 1000 }, (_, i) => ({ id: `u${i}` })),
      },
    ],
    generalizations: [
      { collectionName: "main", nodes: [{ id: "p", title: "Act" }] },
    ],
    properties: { description: "a long text" },
    textValue: { description: "more" },
  } as unknown as INode;

  it("keeps the title and the ids of the children and parents only", () => {
    expect(toBurstSource(node)).toEqual({
      id: "n",
      title: "Create",
      specializations: [{ collectionName: "main", nodes: [{ id: "c1" }] }],
      generalizations: [{ collectionName: "main", nodes: [{ id: "p" }] }],
    });
  });

  it("keeps whether the node is an unclassified bucket", () => {
    const bucket = { ...node, unclassified: true } as INode;
    expect(toBurstSource(bucket).unclassified).toBe(true);
  });
});
