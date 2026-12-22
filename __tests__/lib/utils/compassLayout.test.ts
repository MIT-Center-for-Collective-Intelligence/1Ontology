import {
  COMPASS,
  CompassInput,
  computeCompassLayout,
} from "../../../src/lib/utils/compassLayout";

const ids = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${prefix}${i}`);

const input = (l: number, r: number, t: number, b: number): CompassInput => ({
  centerId: "c",
  leftIds: ids("l", l),
  rightIds: ids("r", r),
  topIds: ids("t", t),
  bottomIds: ids("b", b),
});

type Rect = { id: string; x: number; y: number; w: number; h: number };

// Every drawn box as a rectangle centered on its x, y.
const rectsOf = (layout: ReturnType<typeof computeCompassLayout>): Rect[] => [
  { ...layout.center },
  ...layout.satellites.map((s) => ({ ...s, id: `${s.axis}:${s.id}` })),
  ...layout.labels.map((l) => ({ ...l, id: `label:${l.axis}` })),
];

const overlap = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

describe("computeCompassLayout", () => {
  it("never overlaps two boxes or headings", () => {
    const counts = [0, 1, 2, 5, 7, 12];
    for (const l of counts)
      for (const r of counts)
        for (const t of [0, 1, 3, 6, 9])
          for (const b of [0, 1, 3, 6, 9]) {
            const rects = rectsOf(computeCompassLayout(input(l, r, t, b)));
            for (let i = 0; i < rects.length; i++)
              for (let j = i + 1; j < rects.length; j++) {
                if (overlap(rects[i], rects[j])) {
                  throw new Error(
                    `${rects[i].id} overlaps ${rects[j].id} with ${l}/${r}/${t}/${b}`,
                  );
                }
              }
          }
  });

  it("puts each side's heading just above its column, centered on it", () => {
    const layout = computeCompassLayout(input(1, 3, 0, 0));
    for (const axis of ["left", "right"] as const) {
      const column = layout.satellites.filter((s) => s.axis === axis);
      const heading = layout.labels.find((l) => l.axis === axis)!;
      const top = Math.min(...column.map((s) => s.y - s.h / 2));
      expect(heading.x).toBe(column[0].x);
      expect(heading.y + heading.h / 2).toBe(top - COMPASS.LABEL_GAP);
    }
  });

  it("keeps the side columns clear of wide top and bottom rows", () => {
    const layout = computeCompassLayout(input(2, 2, 6, 6));
    const rowEdge = Math.max(
      ...layout.satellites
        .filter((s) => s.axis === "top" || s.axis === "bottom")
        .map((s) => Math.abs(s.x) + s.w / 2),
    );
    const sideInner = Math.min(
      ...[...layout.satellites, ...layout.labels]
        .filter((s) => s.axis === "left" || s.axis === "right")
        .map((s) => Math.abs(s.x) - s.w / 2),
    );
    expect(sideInner).toBeGreaterThanOrEqual(rowEdge + COMPASS.GAP);
  });

  it("shows at most MAX_LR boxes a side and records the rest", () => {
    const layout = computeCompassLayout(input(0, 73, 0, 0));
    expect(layout.satellites).toHaveLength(COMPASS.MAX_LR);
    expect(layout.overflow).toEqual([
      { axis: "right", total: 73, shown: COMPASS.MAX_LR },
    ]);
    expect(layout.labels.map((l) => l.axis)).toEqual(["right"]);
  });

  it("fits a full side column with its heading in the 540px panel at 1x", () => {
    // The panel is 540px tall and the fit keeps 20px above and below;
    // leave room for the node page's title bar over its top too.
    const layout = computeCompassLayout(input(1, COMPASS.MAX_LR, 0, 0));
    const rects = rectsOf(layout);
    const top = Math.min(...rects.map((r) => r.y - r.h / 2));
    const bottom = Math.max(...rects.map((r) => r.y + r.h / 2));
    expect(bottom - top).toBeLessThanOrEqual(540 - 40 - 75);
  });

  it("only labels the sides that have links", () => {
    expect(computeCompassLayout(input(0, 0, 0, 0)).labels).toEqual([]);
    expect(
      computeCompassLayout(input(1, 0, 0, 2)).labels.map((l) => l.axis),
    ).toEqual(["left", "bottom"]);
  });
});
