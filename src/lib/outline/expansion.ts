/**
 * Which rows are open, shared by the outline and the graph: one set of keys
 * the page keeps, so a node opened in one view is open in the other, and
 * each keeps it while the other tab is shown.
 *
 * A row's key is its node's id, so every row of a node reached by more than
 * one path opens and closes together, and the graph (which draws each node
 * once) has one key for it. A collection row has no node of its own: its key
 * is its own id.
 */

type KeyedRow = { id: string; nodeId?: string; category?: boolean };
type RowTree = KeyedRow & { children?: RowTree[] };

export const treeNodeKey = (row: KeyedRow): string =>
  row.category ? row.id : row.nodeId || row.id || "";

/** Calls `visit` on every row, depth first. */
export function forEachRow<R extends RowTree>(
  rows: readonly R[],
  visit: (row: R) => void,
): void {
  for (const row of rows) {
    visit(row);
    if (row.children?.length) forEachRow(row.children as R[], visit);
  }
}

/** react-arborist's open state for `rows`: the rows whose key is open. */
export function openMapFor(
  rows: readonly RowTree[],
  expanded: ReadonlySet<string>,
): Record<string, boolean> {
  const open: Record<string, boolean> = {};
  forEachRow(rows, (row) => {
    if (expanded.has(treeNodeKey(row))) open[row.id] = true;
  });
  return open;
}

/** `expanded` with `key` open or closed; the same set when nothing changes. */
export function withKeyOpen(
  expanded: Set<string>,
  key: string,
  open: boolean,
): Set<string> {
  if (!key || expanded.has(key) === open) return expanded;
  const next = new Set(expanded);
  if (open) next.add(key);
  else next.delete(key);
  return next;
}
