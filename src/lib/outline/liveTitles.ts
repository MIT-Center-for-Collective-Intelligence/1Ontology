/**
 * The outline's rows are read once, when they are shown. The page keeps a
 * live copy of the open node and the nodes linked to it (its parents,
 * children and the rest), which the compass draws from: their rows take the
 * title from there, so a node renamed by someone else is renamed in the
 * outline too, without reading it again.
 */

type TitledRow = {
  nodeId: string;
  name: string;
  category?: boolean;
  isLoadingPlaceholder?: boolean;
  children?: TitledRow[];
};

/**
 * `rows` with each node's rows named by `titleOf(nodeId)`, where it gives a
 * title. Collection rows and placeholders keep their names. The same array,
 * and the same row objects, wherever nothing changes, so an update that
 * renames nothing renders nothing.
 */
export function withLiveTitles<R extends TitledRow>(
  rows: R[],
  titleOf: (nodeId: string) => string | undefined,
): R[] {
  let changed = false;
  const next = rows.map((row) => {
    let updated = row;
    if (!row.category && !row.isLoadingPlaceholder) {
      const title = titleOf(row.nodeId);
      if (title && title !== row.name) updated = { ...updated, name: title };
    }
    if (row.children?.length) {
      const children = withLiveTitles(row.children as R[], titleOf);
      if (children !== row.children) updated = { ...updated, children };
    }
    if (updated !== row) changed = true;
    return updated;
  });
  return changed ? next : rows;
}
