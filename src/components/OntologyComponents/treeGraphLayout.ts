import { TreeData } from "@components/types/INode";
import { wrapLabel } from "@components/lib/utils/wrapLabel";
import { treeNodeKey } from "@components/lib/outline/expansion";

/** The font labels are measured in. They are drawn at 400, or 600 for
 * collections and the open node, so they are measured at 600: a node's box
 * then fits its label at either weight, and opening another node never
 * changes the layout. */
export const GRAPH_FONT =
  '600 14px Roboto, "Helvetica Neue", Arial, sans-serif';
export const LINE_HEIGHT = 18;
export const PADDING_X = 14;
export const PADDING_Y = 8;
export const MIN_NODE_WIDTH = 40;
export const COLUMN_GAP = 44;
export const ROW_GAP = 14;
/** How many children an open node shows at first, and how many more each
 * "more" node adds. */
export const CHILD_PAGE = 20;
/** Fewer hidden children than this are shown rather than put behind a "more"
 * node: a node that only hides a few is not worth the extra click. */
export const MIN_HIDDEN = 5;

export type TreeGraphNode = {
  key: string;
  /** The row's id in the tree, which its children are keyed under. */
  id: string;
  title: string;
  lines: string[];
  width: number;
  height: number;
  depth: number;
  /** Top-left corner, in graph coordinates. */
  x: number;
  y: number;
  isCategory: boolean;
  isONet: boolean;
  isExpanded: boolean;
  /** Every child of the node, shown or not. */
  childCount: number;
  hasChildren: boolean;
  /** The node's parent in the visible tree, or null for a root. */
  parentKey: string | null;
  nodeId: string;
  /** Its children are in the full node, not in the row yet: open them first. */
  needsLoad: boolean;
  outlineSpineOnly: boolean;
  outlineLoadChildren: boolean;
  /** Stands for children of `parentKey` that are not shown yet; using it
   * shows more of them. */
  isMore: boolean;
  /** For a "more" node, how many children it stands for. */
  hiddenCount: number;
};

export type TreeGraphEdge = {
  id: string;
  source: string;
  target: string;
};

export type TreeGraphLayout = {
  nodes: TreeGraphNode[];
  edges: TreeGraphEdge[];
  /** Centres of the nodes, for bringing one to the middle of the view. */
  centers: Map<string, { x: number; y: number }>;
  width: number;
  height: number;
};

// A node's key, shared with the outline (lib/outline/expansion).
export { treeNodeKey };

/** The key of the node that stands for the hidden children of `parentKey`. */
export const moreNodeKey = (parentKey: string) => `more:${parentKey}`;

/** Keys of the nodes from a root to `targetId`, the target left out. */
export const ancestorKeys = (
  treeData: TreeData[],
  targetId: string | null | undefined,
): string[] => {
  if (!targetId) return [];
  const ancestors: string[] = [];
  const search = (nodes: TreeData[], path: string[]): boolean => {
    for (const node of nodes) {
      const key = treeNodeKey(node);
      if (
        !node.category &&
        (node.nodeId === targetId || node.id === targetId)
      ) {
        ancestors.push(...path);
        return true;
      }
      if (node.children?.length && search(node.children, [...path, key]))
        return true;
    }
    return false;
  };
  search(treeData, []);
  return ancestors;
};

export type MeasureText = (text: string) => number;

const isLazy = (row: TreeData) =>
  !!(row.outlineLoadChildren || row.outlineSpineOnly);

/**
 * Lays the visible tree out left to right. Each depth has its own column, as wide
 * as its widest node. Leaves are stacked top to bottom by depth-first order and
 * every parent is centred over its children, within at least its own height, so
 * that rows at the same depth never overlap. A node reached from several parents
 * (the tree is meant to be a tree) sits under the first; the other parents still
 * get an edge to it.
 *
 * An open node shows its first CHILD_PAGE children, or as many as
 * `shownChildren` gives for it, and a "more" node for the rest. Children in
 * `pinnedKeys` (the path to the open node) are shown wherever they are.
 */
export const layoutTreeGraph = ({
  treeData,
  expandedNodes,
  maxLabelChars,
  measureText = (text) => text.length * 8,
  childCountFor,
  shownChildren,
  pinnedKeys,
}: {
  treeData: TreeData[];
  expandedNodes: Set<string>;
  maxLabelChars?: number;
  measureText?: MeasureText;
  /** The number of children when a row's own are not loaded yet. */
  childCountFor?: (row: TreeData) => number | undefined;
  /** How many children each open node shows, by its key. */
  shownChildren?: ReadonlyMap<string, number>;
  /** Keys shown even past their parent's limit. */
  pinnedKeys?: ReadonlySet<string>;
}): TreeGraphLayout => {
  const rows = new Map<string, TreeData>();
  const depthOf = new Map<string, number>();
  const parentOf = new Map<string, string | null>();
  const childrenOf = new Map<string, string[]>();
  const edgePairs = new Map<string, [string, string]>();
  const hiddenOf = new Map<string, number>();
  const roots: string[] = [];
  const walked = new Set<string>();

  // A loaded row counts its rows. A lazy one counts what it lists, which can
  // be more than the one child on the path it may carry already.
  const childCount = (row: TreeData) => {
    const given = childCountFor?.(row);
    if (given !== undefined) return given;
    const loaded = row.children?.length ?? 0;
    return isLazy(row) ? Math.max(loaded, row.childCount ?? 0) : loaded;
  };

  const add = (key: string, parentKey: string | null, depth: number) => {
    depthOf.set(key, depth);
    parentOf.set(key, parentKey);
    childrenOf.set(key, []);
    if (parentKey === null) roots.push(key);
    else childrenOf.get(parentKey)!.push(key);
  };

  const visit = (row: TreeData, parentKey: string | null, depth: number) => {
    const key = treeNodeKey(row);
    if (!key) return;
    const known = rows.get(key);
    // The same node can be reached again through another parent; keep the fuller
    // copy of it, along with the children shown under it.
    if (!known || childCount(row) > childCount(known)) rows.set(key, row);
    if (!depthOf.has(key)) add(key, parentKey, depth);
    if (!expandedNodes.has(key) || walked.has(key)) return;
    walked.add(key);
    const children = row.children ?? [];
    let limit = shownChildren?.get(key) ?? CHILD_PAGE;
    if (children.length - limit < MIN_HIDDEN) limit = children.length;
    let hidden = 0;
    children.forEach((child, index) => {
      const childKey = treeNodeKey(child);
      if (index >= limit && !(childKey && pinnedKeys?.has(childKey))) {
        hidden += 1;
        return;
      }
      if (childKey) edgePairs.set(`${key}->${childKey}`, [key, childKey]);
      visit(child, key, depth + 1);
    });
    if (hidden > 0) {
      const moreKey = moreNodeKey(key);
      hiddenOf.set(moreKey, hidden);
      add(moreKey, key, depth + 1);
    }
  };
  treeData.forEach((row) => visit(row, null, 0));

  const measured = new Map<
    string,
    {
      title: string;
      lines: string[];
      width: number;
      height: number;
      depth: number;
    }
  >();
  const columnWidth: number[] = [];
  const titleOf = (key: string) => {
    const hidden = hiddenOf.get(key);
    return hidden !== undefined ? `${hidden} more` : rows.get(key)?.name || "";
  };
  for (const key of depthOf.keys()) {
    const title = titleOf(key);
    const wrapped = maxLabelChars ? wrapLabel(title, maxLabelChars) : title;
    const lines = wrapped ? wrapped.split("\n") : [""];
    const textWidth = Math.max(0, ...lines.map(measureText));
    const width = Math.ceil(
      Math.max(MIN_NODE_WIDTH, textWidth + PADDING_X * 2 + 2),
    );
    const height = Math.ceil(lines.length * LINE_HEIGHT + PADDING_Y * 2 + 2);
    const depth = depthOf.get(key)!;
    columnWidth[depth] = Math.max(columnWidth[depth] ?? 0, width);
    measured.set(key, { title, lines, width, height, depth });
  }

  const columnX: number[] = [];
  for (let depth = 0, x = 0; depth < columnWidth.length; depth++) {
    columnX[depth] = x;
    x += (columnWidth[depth] ?? 0) + COLUMN_GAP;
  }

  const centerY = new Map<string, number>();
  let cursor = 0;
  const place = (key: string) => {
    const { height } = measured.get(key)!;
    const children = childrenOf.get(key) ?? [];
    const start = cursor;
    children.forEach(place);
    if (children.length === 0) {
      cursor = start + height + ROW_GAP;
      centerY.set(key, start + height / 2);
      return;
    }
    if (cursor - start < height + ROW_GAP) {
      cursor = start + height + ROW_GAP;
      centerY.set(key, start + height / 2);
      return;
    }
    const first = centerY.get(children[0])!;
    const last = centerY.get(children[children.length - 1])!;
    centerY.set(key, (first + last) / 2);
  };
  roots.forEach(place);

  const centers = new Map<string, { x: number; y: number }>();
  const nodes: TreeGraphNode[] = [];
  let width = 0;
  let height = 0;
  for (const [key, item] of measured) {
    const left = columnX[item.depth] ?? 0;
    const center = centerY.get(key)!;
    const top = center - item.height / 2;
    centers.set(key, { x: left + item.width / 2, y: center });
    width = Math.max(width, left + item.width);
    height = Math.max(height, center + item.height / 2);
    const parentKey = parentOf.get(key) ?? null;
    const hidden = hiddenOf.get(key);
    const base = {
      key,
      id: key,
      title: item.title,
      lines: item.lines,
      width: item.width,
      height: item.height,
      depth: item.depth,
      x: left,
      y: top,
      parentKey,
    };
    if (hidden !== undefined) {
      nodes.push({
        ...base,
        isCategory: false,
        isONet: false,
        isExpanded: false,
        childCount: 0,
        hasChildren: false,
        nodeId: key,
        needsLoad: false,
        outlineSpineOnly: false,
        outlineLoadChildren: false,
        isMore: true,
        hiddenCount: hidden,
      });
      continue;
    }
    const row = rows.get(key)!;
    const count = childCount(row);
    nodes.push({
      ...base,
      isCategory: !!row.category,
      isONet: !!row.oNetTask,
      isExpanded: expandedNodes.has(key),
      childCount: count,
      hasChildren: count > 0,
      nodeId: row.nodeId || key,
      needsLoad: isLazy(row),
      outlineSpineOnly: !!row.outlineSpineOnly,
      outlineLoadChildren: !!row.outlineLoadChildren,
      isMore: false,
      hiddenCount: 0,
    });
  }

  // Every visible child whose parent is also visible gets an edge, however it
  // came into view, so a visible node is never left detached from its parent.
  for (const key of measured.keys()) {
    const parent = parentOf.get(key);
    if (parent && measured.has(parent))
      edgePairs.set(`${parent}->${key}`, [parent, key]);
  }

  const edges: TreeGraphEdge[] = [...edgePairs.values()].map(
    ([source, target]) => ({
      id: `${source}->${target}`,
      source,
      target,
    }),
  );
  return { nodes, edges, centers, width, height };
};

/** The keys from the root down to `selectedId` in the visible graph, both ends
 * included; empty when it is not shown. */
export const openPathKeys = (
  nodes: TreeGraphNode[],
  selectedId: string | null | undefined,
): Set<string> => {
  const open = new Set<string>();
  if (!selectedId) return open;
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  let current: string | null | undefined = selectedId;
  while (current && byKey.has(current) && !open.has(current)) {
    open.add(current);
    current = byKey.get(current)!.parentKey;
  }
  return open;
};

/** `key` and every node shown under it. */
export const subtreeKeys = (
  nodes: TreeGraphNode[],
  key: string,
): Set<string> => {
  const childrenOf = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentKey) continue;
    const list = childrenOf.get(node.parentKey);
    if (list) list.push(node.key);
    else childrenOf.set(node.parentKey, [node.key]);
  }
  const shown = new Set<string>();
  const stack = [key];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (shown.has(next)) continue;
    shown.add(next);
    for (const child of childrenOf.get(next) ?? []) stack.push(child);
  }
  return shown;
};
