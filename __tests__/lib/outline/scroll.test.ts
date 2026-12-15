import {
  easeOutCubic,
  offsetForMode,
  resolveScrollMode,
  revealChildrenOffset,
} from "../../../src/lib/outline/scroll";

const ROW = 30;
// A 600px list scrolled to 300: rows 10 to 29 are in view.
const view = { top: 300, height: 600 };

describe("resolveScrollMode", () => {
  it("leaves a row that is in view where it is", () => {
    expect(resolveScrollMode(450, ROW, view, "auto")).toBe("none");
    expect(resolveScrollMode(450, ROW, view, "smart")).toBe("none");
  });

  it("brings a row just off screen in at the nearer edge", () => {
    expect(resolveScrollMode(240, ROW, view, "auto")).toBe("top");
    expect(resolveScrollMode(960, ROW, view, "auto")).toBe("bottom");
  });

  it("treats a row cut by an edge as off screen", () => {
    expect(resolveScrollMode(285, ROW, view, "auto")).toBe("top");
    expect(resolveScrollMode(885, ROW, view, "auto")).toBe("bottom");
  });

  it("centers a row more than a screen away, so its neighbours show", () => {
    expect(resolveScrollMode(3000, ROW, view, "auto")).toBe("center");
    expect(resolveScrollMode(0, ROW, { top: 3000, height: 600 }, "smart")).toBe(
      "center",
    );
  });

  it("follows an explicit alignment even for a row in view", () => {
    expect(resolveScrollMode(450, ROW, view, "start")).toBe("top");
    expect(resolveScrollMode(450, ROW, view, "end")).toBe("bottom");
    expect(resolveScrollMode(450, ROW, view, "center")).toBe("center");
  });
});

describe("offsetForMode", () => {
  it("keeps one row of context above a row brought in at the top", () => {
    expect(offsetForMode("top", 240, ROW, 600)).toBe(210);
  });

  it("keeps one row of context below a row brought in at the bottom", () => {
    // The row ends at 990; with one row under it the view ends at 1020.
    expect(offsetForMode("bottom", 960, ROW, 600)).toBe(1020 - 600);
  });

  it("puts a centered row in the middle of the view", () => {
    const offset = offsetForMode("center", 3000, ROW, 600);
    expect(offset + 600 / 2).toBe(3000 + ROW / 2);
  });
});

describe("revealChildrenOffset", () => {
  it("does not move when the children are already in view", () => {
    expect(revealChildrenOffset(450, 600, ROW, view)).toBe(300);
  });

  it("scrolls down just far enough to show the last child", () => {
    // Parent at 600, children down to 960: the view must end past 960.
    const offset = revealChildrenOffset(600, 960, ROW, view);
    expect(offset).toBeGreaterThan(300);
    expect(offset + 600).toBeGreaterThanOrEqual(960);
    expect(offset).toBeLessThanOrEqual(600);
  });

  it("never scrolls the opened row out of the top", () => {
    // Fifty children: they cannot all fit, so the parent stops near the top.
    const offset = revealChildrenOffset(600, 600 + 51 * ROW, ROW, view);
    expect(offset).toBe(600 - ROW / 2);
    expect(offset).toBeLessThanOrEqual(600);
  });

  it("leaves the view alone when the opened row is not in it", () => {
    expect(revealChildrenOffset(100, 400, ROW, view)).toBe(300);
    expect(revealChildrenOffset(1000, 1300, ROW, view)).toBe(300);
  });

  it("never scrolls up", () => {
    expect(
      revealChildrenOffset(310, 2000, ROW, view),
    ).toBeGreaterThanOrEqual(300);
  });
});

describe("easeOutCubic", () => {
  it("starts at 0, ends at 1, and moves fastest at first", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.25)).toBeGreaterThan(0.25);
    expect(easeOutCubic(0.5) - easeOutCubic(0.25)).toBeGreaterThan(
      easeOutCubic(1) - easeOutCubic(0.75),
    );
  });
});
