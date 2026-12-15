/**
 * Scroll positions for the outline's rows. The outline is a virtual list of
 * fixed-height rows, so a row's place is its index times the row height; these
 * functions work on those numbers alone, apart from the DOM, so they can be
 * tested.
 */

export type RowAlign = "auto" | "smart" | "center" | "end" | "start";

/** Where a row should end up: at the top, at the bottom, in the middle, or
 * where it is ("none", when it is already in view). */
export type ScrollMode = "none" | "top" | "bottom" | "center";

export type Viewport = { top: number; height: number };

/**
 * Decides once, before scrolling, where the row goes. "auto" and "smart" do
 * not move a row already in view; a row within a screen of the view comes in
 * at the nearer edge, and a row further off goes to the middle, so the rows
 * around it are in view too.
 */
export function resolveScrollMode(
  rowTop: number,
  rowHeight: number,
  view: Viewport,
  align: RowAlign,
): ScrollMode {
  if (align === "start") return "top";
  if (align === "end") return "bottom";
  if (align === "center") return "center";
  const rowBottom = rowTop + rowHeight;
  const viewBottom = view.top + view.height;
  if (rowTop >= view.top && rowBottom <= viewBottom) return "none";
  const near =
    rowBottom > view.top - view.height && rowTop < viewBottom + view.height;
  if (!near) return "center";
  return rowTop < view.top ? "top" : "bottom";
}

/** The scroll offset that puts a row where `mode` says, keeping one row of
 * context beside it at an edge. Not clamped. */
export function offsetForMode(
  mode: Exclude<ScrollMode, "none">,
  rowTop: number,
  rowHeight: number,
  viewHeight: number,
): number {
  switch (mode) {
    case "top":
      return rowTop - rowHeight;
    case "bottom":
      return rowTop + 2 * rowHeight - viewHeight;
    case "center":
      return rowTop - (viewHeight - rowHeight) / 2;
  }
}

/**
 * After a row is opened, the offset that shows its children: scroll down only
 * as far as the last child, and never so far that the opened row itself
 * leaves the top. Returns the current offset when nothing should move: the
 * children are in view already, or the row is not (the user scrolled away).
 */
export function revealChildrenOffset(
  parentTop: number,
  blockBottom: number,
  rowHeight: number,
  view: Viewport,
): number {
  const viewBottom = view.top + view.height;
  if (parentTop < view.top || parentTop + rowHeight > viewBottom) {
    return view.top;
  }
  if (blockBottom <= viewBottom) return view.top;
  const showAll = blockBottom - view.height + rowHeight / 2;
  const keepParent = parentTop - rowHeight / 2;
  return Math.max(view.top, Math.min(showAll, keepParent));
}

/** Ease-out cubic: fast at first, settling softly. */
export const easeOutCubic = (p: number): number => 1 - Math.pow(1 - p, 3);
