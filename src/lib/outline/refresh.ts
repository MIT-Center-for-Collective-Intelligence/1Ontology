/**
 * When a row of the outline (or a node of the graph) that is opened has its
 * children read again. The outline reads a row's children once, when it is
 * first opened; opened again later, they may be out of date.
 */

type RefreshRow = {
  category?: boolean;
  isCategory?: boolean;
  outlineSpineOnly?: boolean;
  outlineLoadChildren?: boolean;
};

/**
 * True when `row`'s children are to be read again: they are loaded (a lazy
 * row is read by opening it anyway), they were read `ttlMs` or more ago (or
 * never, as far as the page knows), and the row is a node's, not a
 * collection's (which is part of its node's level), and not on the path to
 * the open node (`onPath`), which each navigation reads again.
 */
export function outlineRowNeedsRead(
  row: RefreshRow,
  {
    readAt,
    now,
    ttlMs,
    onPath,
  }: {
    readAt: number | undefined;
    now: number;
    ttlMs: number;
    onPath: boolean;
  },
): boolean {
  if (row.category || row.isCategory) return false;
  if (row.outlineSpineOnly || row.outlineLoadChildren) return false;
  if (onPath) return false;
  return readAt === undefined || now - readAt >= ttlMs;
}
