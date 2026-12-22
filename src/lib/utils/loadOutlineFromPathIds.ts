import {
  collection,
  documentId,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { NODES } from "@components/lib/firestoreClient/collections";
import { UNCLASSIFIED_COLLECTION } from "@components/lib/CONSTANTS";
import {
  choosePrimaryParentId,
  parentIdsFromGeneralizations,
} from "@components/lib/utils/derivedNavigation";
import { INode, TreeData } from "@components/types/INode";

const DOC_ID_IN_LIMIT = 30;

function isRootNode(n: INode): boolean {
  const root = (n as { root?: unknown }).root;
  return root === true || root === "true";
}

function unclassifiedCategoryName(): string {
  return `[${UNCLASSIFIED_COLLECTION}]`;
}

/** Find a non-category row's tree id by Firestore nodeId. */
function findTreeIdByNodeId(items: TreeData[], nodeId: string): string | null {
  for (const item of items) {
    if (!item.category && item.nodeId === nodeId) return item.id;
    if (item.children?.length) {
      const found = findTreeIdByNodeId(item.children, nodeId);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Missing path children under a root (or a node that has an unclassified
 * collection) nest under `[unclassified]`. Under an `unclassified: true`
 * bucket node they are direct children.
 */
function shouldNestMissingUnderUnclassifiedCategory(parent: INode): boolean {
  if (parent.unclassified) return false;
  if (isRootNode(parent)) return true;
  return (parent.specializations || []).some(
    (c) => c.collectionName === UNCLASSIFIED_COLLECTION,
  );
}

/**
 * Sibling ids safe for outline loading. Skips enumerating huge unclassified
 * buckets (tens of thousands of nodes); only keeps the next path child.
 */
export function collectOutlineSiblingIds(
  n: INode,
  pathChildId?: string,
): string[] {
  if (n.unclassified) {
    return pathChildId ? [pathChildId] : [];
  }
  const ids: string[] = [];
  for (const c of n.specializations || []) {
    if (c.collectionName === UNCLASSIFIED_COLLECTION) {
      if (
        pathChildId &&
        (c.nodes || []).some((link) => link.id === pathChildId)
      ) {
        ids.push(pathChildId);
      }
      continue;
    }
    for (const link of c.nodes || []) {
      if (link.id) ids.push(link.id);
    }
  }
  return ids;
}

/**
 * Strip/limit unclassified bucket contents on path nodes so outline builders
 * never materialize tens of thousands of sibling rows from the document.
 * Keeps only the next path child under `[unclassified]` when present.
 */
export function prepareNodesForOutline(
  nodesById: Record<string, INode>,
  pathIds: string[],
): Record<string, INode> {
  const out: Record<string, INode> = { ...nodesById };
  for (let i = 0; i < pathIds.length; i++) {
    const id = pathIds[i];
    const n = out[id];
    if (!n) continue;
    const pathChildId = pathIds[i + 1];
    if (n.unclassified) {
      out[id] = { ...n, specializations: [] };
      continue;
    }
    const specs = n.specializations || [];
    if (!specs.some((c) => c.collectionName === UNCLASSIFIED_COLLECTION)) {
      continue;
    }
    out[id] = {
      ...n,
      specializations: specs.map((c) => {
        if (c.collectionName !== UNCLASSIFIED_COLLECTION) return c;
        const keep = pathChildId
          ? (c.nodes || []).filter((link) => link.id === pathChildId)
          : [];
        return { ...c, nodes: keep };
      }),
    };
  }
  return out;
}

/**
 * Place `nextTree` under the parent row when it is on the path but missing
 * from stored specializations (common for unclassified parking).
 */
export function injectMissingPathChild(
  oneLevel: TreeData[],
  parent: INode,
  parentTreeId: string,
  nextTree: TreeData,
): TreeData[] {
  const existingId = findTreeIdByNodeId(oneLevel, nextTree.nodeId);
  if (existingId) {
    return attachChildAlongPath(
      oneLevel,
      existingId,
      nextTree.nodeId,
      nextTree,
    );
  }

  if (shouldNestMissingUnderUnclassifiedCategory(parent)) {
    const catName = unclassifiedCategoryName();
    const idx = oneLevel.findIndex((c) => c.category && c.name === catName);
    if (idx >= 0) {
      return oneLevel.map((c, i) => {
        if (i !== idx) return c;
        const kids = c.children || [];
        if (findTreeIdByNodeId(kids, nextTree.nodeId)) {
          return {
            ...c,
            children: attachChildAlongPath(
              kids,
              nextTree.id,
              nextTree.nodeId,
              nextTree,
            ),
          };
        }
        return { ...c, children: [...kids, nextTree] };
      });
    }
    const collectionPathId = `${parentTreeId}-${UNCLASSIFIED_COLLECTION}`;
    const nested =
      nextTree.id === `${collectionPathId}-${nextTree.nodeId}`
        ? nextTree
        : { ...nextTree, id: `${collectionPathId}-${nextTree.nodeId}` };
    const catRow: TreeData = {
      id: collectionPathId,
      nodeId: parent.id,
      name: catName,
      nodeType: parent.nodeType,
      category: true,
      children: [nested],
    };
    return [...oneLevel, catRow];
  }

  return [...oneLevel, nextTree];
}

/**
 * Batched node fetch by id (Firestore `in` limit per query).
 */
export async function batchGetNodesByIds(
  db: any,
  ids: string[],
  appName?: string,
): Promise<Record<string, INode>> {
  const out: Record<string, INode> = {};
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += DOC_ID_IN_LIMIT) {
    chunks.push(unique.slice(i, i + DOC_ID_IN_LIMIT));
  }

  const snaps = await Promise.all(
    chunks.map((chunk) =>
      getDocs(
        query(
          collection(db, NODES),
          where(documentId(), "in", chunk),
          where("deleted", "==", false),
        ),
      ),
    ),
  );
  for (const snap of snaps) {
    snap.forEach((d) => {
      const node = { id: d.id, ...d.data() } as INode;
      if (appName && node.appName !== appName) return;
      out[d.id] = node;
    });
  }
  return out;
}

/**
 * How many children a node lists, across its collections. A node from the
 * outline endpoint (lib/outline/outlineLevel) carries the count instead of
 * the lists.
 */
export function listedChildCount(n: INode): number {
  if (Array.isArray(n.specializations))
    return n.specializations.reduce(
      (total, c) => total + (c.nodes || []).length,
      0,
    );
  const given = (n as { childCount?: unknown }).childCount;
  return typeof given === "number" ? given : 0;
}

/**
 * A node's children as the outline lists them, for telling when they
 * change: each collection's name and its children's ids, in order, so that
 * a child added, removed, swapped, reordered or moved to another collection
 * changes it. The unclassified collection, which can list tens of thousands
 * and is never listed, counts by its size only.
 */
export function listedChildrenKey(n: INode): string[] {
  return (Array.isArray(n.specializations) ? n.specializations : []).map(
    (collection) =>
      collection.collectionName === UNCLASSIFIED_COLLECTION
        ? `${collection.collectionName}#${(collection.nodes || []).length}`
        : `${collection.collectionName}:${(collection.nodes || [])
            .map((link) => link?.id ?? "")
            .join(",")}`,
  );
}

export function nodeHasNonEmptySpecializations(n: INode): boolean {
  if (n.specializations) {
    for (const c of n.specializations) {
      if ((c.nodes || []).length > 0) return true;
    }
  }
  return false;
}

/**
 * When walking the path root→…→focused, true means this node's outline row need only
 * the path child; false means expanding should load full specializations.
 */
export function pathAllowsOnlyPathChild(
  n: INode,
  nextOnPath: string | null,
): boolean {
  if (nextOnPath === null) {
    return !nodeHasNonEmptySpecializations(n);
  }
  const allIds: string[] = [];
  for (const c of n.specializations || []) {
    for (const link of c.nodes || []) {
      allIds.push(link.id);
    }
  }
  if (allIds.length === 0) return false;
  if (allIds.length === 1) return allIds[0] === nextOnPath;
  return false;
}

function makeShallowChild(
  childId: string,
  pathBasedId: string,
  childNode: INode | undefined,
  collectionIndex: number,
  isMain: boolean,
): TreeData {
  if (!childNode) {
    return {
      id: `${pathBasedId}-${childId}`,
      nodeId: childId,
      name: "…",
      nodeType: "group",
      // Make this an internal node so the UI shows a chevron.
      children: [],
      hasUnresolvedChildren: true,
    };
  }
  const count = listedChildCount(childNode);
  const lazy = count > 0;
  const row: TreeData = {
    id: `${pathBasedId}-${childId}`,
    nodeId: childId,
    name: childNode.title,
    nodeType: childNode.nodeType,
    ...(childNode.unclassified && { unclassified: true }),
    ...(childNode.oNetTask && { oNetTask: true }),
    // If the node has children, keep an empty array so react-arborist treats
    // it as an internal node and renders the chevron.
    children: lazy ? [] : undefined,
    hasUnresolvedChildren: lazy,
    outlineSpineOnly: lazy,
    // The graph shows the count before the children are read. Not for an
    // unclassified bucket, whose children are never listed.
    ...(lazy && !childNode.unclassified && { childCount: count }),
    category: false,
  };
  (row as any).isMainItem = isMain;
  (row as any).originalCollectionIndex = collectionIndex;
  return row;
}

/**
 * One outline level: main and category collections, children are lazy (no grand-children in tree data).
 */
export function buildOneLevelFromSpecializations(
  node: INode,
  parentPathId: string,
  childById: Record<string, INode | undefined>,
  _visited: Set<string> = new Set(),
): TreeData[] {
  const childrenInOrder: TreeData[] = [];

  const allCollections = node.specializations || [];

  if (allCollections.length > 0) {
    for (let i = 0; i < allCollections.length; i++) {
      const collection = allCollections[i];
      const collectionRefs = (collection.nodes || []).length;

      if (collection.collectionName === "main") {
        for (const child of collection.nodes || []) {
          const childNode = childById[child.id];
          const built = makeShallowChild(
            child.id,
            parentPathId,
            childNode,
            i,
            true,
          );
          childrenInOrder.push(built);
        }
      } else {
        const collectionPathId = `${parentPathId}-${collection.collectionName}`;
        const collectionChildren: TreeData[] = [];
        for (const child of collection.nodes || []) {
          const childNode = childById[child.id];
          const built = makeShallowChild(
            child.id,
            collectionPathId,
            childNode,
            i,
            false,
          );
          collectionChildren.push(built);
        }
        const catRow: TreeData = {
          id: collectionPathId,
          nodeId: node.id,
          name: `[${collection.collectionName}]`,
          nodeType: node.nodeType,
          category: true,
          children: collectionChildren,
          ...(node.unclassified && { unclassified: true }),
          ...(node.oNetTask && { oNetTask: true }),
          ...(collectionRefs > 0 && collectionChildren.length === 0
            ? { hasUnresolvedChildren: true }
            : {}),
        };
        (catRow as any).originalCollectionIndex = i;
        childrenInOrder.push(catRow);
      }
    }
  }

  return childrenInOrder;
}

export function collectSpecializationChildIds(n: INode): string[] {
  const ids: string[] = [];
  if (n.specializations) {
    for (const c of n.specializations) {
      for (const link of c.nodes || []) {
        ids.push(link.id);
      }
    }
  }
  return ids;
}

function buildSpineSegment(
  pathIds: string[],
  startIndex: number,
  nodesById: Record<string, INode>,
): TreeData {
  const id = pathIds[startIndex];
  const pathBasedId = pathIds.slice(0, startIndex + 1).join("-");
  const n = nodesById[id];
  const isLast = startIndex === pathIds.length - 1;

  if (isLast) {
    if (!n) {
      return {
        id: pathBasedId,
        nodeId: id,
        name: "…",
        nodeType: "group",
        hasUnresolvedChildren: true,
      };
    }
    const leafLazy = nodeHasNonEmptySpecializations(n);
    return {
      id: pathBasedId,
      nodeId: id,
      name: n.title,
      nodeType: n.nodeType,
      ...(n.unclassified && { unclassified: true }),
      ...(n.oNetTask && { oNetTask: true }),
      children: leafLazy ? [] : undefined,
      hasUnresolvedChildren: leafLazy,
      outlineLoadChildren: leafLazy,
    };
  }

  const nextId = pathIds[startIndex + 1];
  if (!n) {
    return {
      id: pathBasedId,
      nodeId: id,
      name: "…",
      nodeType: "group",
      children: [buildSpineSegment(pathIds, startIndex + 1, nodesById)],
      hasUnresolvedChildren: true,
      outlineSpineOnly: true,
    };
  }
  const onlyPath = pathAllowsOnlyPathChild(n, nextId);
  const child = buildSpineSegment(pathIds, startIndex + 1, nodesById);
  const hasMore = !onlyPath;
  return {
    id: pathBasedId,
    nodeId: id,
    name: n.title,
    nodeType: n.nodeType,
    ...(n.unclassified && { unclassified: true }),
    ...(n.oNetTask && { oNetTask: true }),
    children: [child],
    hasUnresolvedChildren: hasMore,
    outlineSpineOnly: hasMore,
  };
}

export function buildPathSpineTree(
  pathIds: string[],
  nodesById: Record<string, INode>,
  focusedId: string,
): TreeData[] {
  if (pathIds.length === 0) return [];
  const p =
    pathIds[pathIds.length - 1] === focusedId
      ? pathIds
      : [...pathIds, ...(pathIds.includes(focusedId) ? [] : [focusedId])];
  return [buildSpineSegment(p, 0, nodesById)];
}

function attachChildAlongPath(
  children: TreeData[],
  nextTreeId: string,
  nextNodeId: string,
  nextNode: TreeData,
): TreeData[] {
  return children.map((c) => {
    if (c.id === nextTreeId || c.nodeId === nextNodeId) {
      return nextNode;
    }
    if (c.children) {
      return {
        ...c,
        children: attachChildAlongPath(
          c.children,
          nextTreeId,
          nextNodeId,
          nextNode,
        ),
      };
    }
    return c;
  });
}

/**
 * Build the canonical path outline, but also show siblings at each path level.
 *
 * - For every node on the `pathIds`, we render its full one-level specializations (shallow).
 * - We recursively expand only the next node in the canonical path.
 * - This still does NOT load the whole ontology: only path nodes + their direct children.
 */
export function buildPathTreeWithSiblings(
  pathIds: string[],
  nodesById: Record<string, INode>,
  childById: Record<string, INode | undefined>,
  focusedId: string,
): TreeData[] {
  if (pathIds.length === 0) return [];
  const p =
    pathIds[pathIds.length - 1] === focusedId
      ? pathIds
      : [...pathIds, ...(pathIds.includes(focusedId) ? [] : [focusedId])];

  const build = (index: number, treeId: string): TreeData => {
    const nodeId = p[index];
    const node = nodesById[nodeId];
    const isLast = index === p.length - 1;

    if (!node) {
      return {
        id: treeId,
        nodeId,
        name: "",
        nodeType: "group",
        hasUnresolvedChildren: true,
        children: undefined,
      };
    }

    const hasKids = !node.unclassified && nodeHasNonEmptySpecializations(node);
    if (isLast) {
      return {
        id: treeId,
        nodeId,
        name: node.title,
        nodeType: node.nodeType,
        ...(node.unclassified && { unclassified: true }),
        ...(node.oNetTask && { oNetTask: true }),
        children: hasKids ? [] : undefined,
        hasUnresolvedChildren: hasKids,
        outlineLoadChildren: hasKids,
        ...(hasKids && { childCount: listedChildCount(node) }),
      };
    }

    const nextNodeId = p[index + 1];

    const oneLevel = buildOneLevelFromSpecializations(node, treeId, childById);
    let actualNextTreeId = `${treeId}-${nextNodeId}`;
    const findId = (items: TreeData[]): boolean => {
      for (const item of items) {
        if (!item.category && item.nodeId === nextNodeId) {
          actualNextTreeId = item.id;
          return true;
        }
        if (item.children && findId(item.children)) {
          return true;
        }
      }
      return false;
    };
    const foundInSpecializations = findId(oneLevel);

    // Path child not listed on parent specializations (e.g. unclassified
    // parking with too many children to store): nest under [unclassified]
    // when the parent is a root / has that collection.
    if (
      !foundInSpecializations &&
      shouldNestMissingUnderUnclassifiedCategory(node)
    ) {
      actualNextTreeId = `${treeId}-${UNCLASSIFIED_COLLECTION}-${nextNodeId}`;
    }

    const nextTree = build(index + 1, actualNextTreeId);
    const children = foundInSpecializations
      ? attachChildAlongPath(oneLevel, actualNextTreeId, nextNodeId, nextTree)
      : injectMissingPathChild(oneLevel, node, treeId, nextTree);

    return {
      id: treeId,
      nodeId,
      name: node.title,
      nodeType: node.nodeType,
      ...(node.unclassified && { unclassified: true }),
      ...(node.oNetTask && { oNetTask: true }),
      children,
      hasUnresolvedChildren: true,
      outlineSpineOnly: false,
    };
  };

  return [build(0, p[0])];
}

/**
 * Resolve `pathIds` on the node document, or walk primaryParentId /
 * generalizations upward until a root.
 *
 * Stale pathIds often look like `[self]` for nodes parked under unclassified
 * when the reverse specialization was never written (too many children). In
 * that case walk parents from generalizations instead of treating the node
 * as an outline root.
 */
export async function resolvePathIds(
  node: INode,
  fetchNode: (id: string) => Promise<INode | null>,
): Promise<{ pathIds: string[]; usedPrimaryParentFallback: boolean }> {
  const parentHintIds = parentIdsFromGeneralizations(node.generalizations);
  const hasParentHint = !!node.primaryParentId || parentHintIds.length > 0;
  const looksLikeOrphanRoot =
    !isRootNode(node) &&
    Array.isArray(node.pathIds) &&
    node.pathIds.length === 1 &&
    node.pathIds[0] === node.id;

  if (
    node.pathIds &&
    node.pathIds.length > 0 &&
    !(looksLikeOrphanRoot && hasParentHint)
  ) {
    return { pathIds: node.pathIds, usedPrimaryParentFallback: false };
  }

  const chain: string[] = [node.id];
  let cur: INode | null = node;
  const seen = new Set<string>([node.id]);

  const nextParentId = (n: INode): string | null =>
    n.primaryParentId || choosePrimaryParentId(n.generalizations);

  let parentId = nextParentId(cur);
  while (parentId) {
    if (seen.has(parentId)) break;
    seen.add(parentId);
    const p = await fetchNode(parentId);
    if (!p) break;
    // A parent that knows its own path ends the walk: the rest of the way
    // up is that path, read with the parent instead of one query per level.
    const stored = storedPathOf(p);
    if (stored && !chain.some((id) => stored.includes(id))) {
      return {
        pathIds: [...stored, ...chain.slice().reverse()],
        usedPrimaryParentFallback: true,
      };
    }
    chain.push(p.id);
    cur = p;
    parentId = nextParentId(cur);
  }
  chain.reverse();
  return { pathIds: chain, usedPrimaryParentFallback: true };
}

/**
 * A node's stored path from its root to itself, when it can be trusted: it
 * ends at the node, and is not the stale `[self]` of a node that has a
 * parent (see resolvePathIds).
 */
function storedPathOf(n: INode): string[] | null {
  const path = n.pathIds;
  if (!Array.isArray(path) || path.length === 0) return null;
  if (path[path.length - 1] !== n.id) return null;
  const hasParent =
    !!n.primaryParentId ||
    parentIdsFromGeneralizations(n.generalizations).length > 0;
  if (path.length === 1 && !isRootNode(n) && hasParent) return null;
  return path;
}

/**
 * Carry loaded subtrees from `oldTree` into `newTree` where row ids match
 * so that old expansion survives when outline is rebuilt by navigation
 */
export function mergePreservedSubtrees(
  newTree: TreeData[],
  oldTree: TreeData[] | undefined,
): TreeData[] {
  if (!oldTree?.length) return newTree;
  const oldById = new Map(oldTree.map((row) => [row.id, row]));
  return newTree.map((newRow) => {
    const oldRow = oldById.get(newRow.id);
    // No prior row with this id, nothing to merge
    if (!oldRow) return newRow;
    // "Loaded" = has real children; rows have empty array to show a chevron without loading
    const newHasLoaded = !!newRow.children && newRow.children.length > 0;
    const oldHasLoaded = !!oldRow.children && oldRow.children.length > 0;
    // newRow is lazy but oldRow has the user's expansion: keep oldRow's subtree and lazy flags
    if (!newHasLoaded && oldHasLoaded) {
      return {
        ...newRow,
        children: oldRow.children,
        outlineSpineOnly: oldRow.outlineSpineOnly,
        outlineLoadChildren: oldRow.outlineLoadChildren,
        hasUnresolvedChildren:
          oldRow.hasUnresolvedChildren ?? newRow.hasUnresolvedChildren,
      } as TreeData;
    }
    // If both is expanded, keep fresh structure here, recurse to carry deeper expansions
    if (newHasLoaded && oldHasLoaded) {
      return {
        ...newRow,
        children: mergePreservedSubtrees(newRow.children!, oldRow.children!),
      } as TreeData;
    }
    return newRow;
  });
}

/**
 * Map and replace a node by `TreeData.id`, preserving the rest of the tree.
 */
export function mapTreeAtId(
  tree: TreeData[],
  targetId: string,
  replace: (n: TreeData) => TreeData,
): TreeData[] {
  return tree.map((n) => {
    if (n.id === targetId) return replace(n);
    if (n.children)
      return { ...n, children: mapTreeAtId(n.children, targetId, replace) };
    return n;
  });
}

/**
 * Mark spine expanded: inject full one-level specializations, merge with prior subtree on same `nodeId`.
 */
export function replaceSpineWithOneLevel(
  tree: TreeData[],
  targetTreeId: string,
  parentNode: INode,
  childById: Record<string, INode | undefined>,
): TreeData[] {
  return mapTreeAtId(tree, targetTreeId, (node) => {
    if (node.nodeId !== parentNode.id) return node;
    const next = buildOneLevelFromSpecializations(
      parentNode,
      node.id,
      childById,
    );
    return {
      ...node,
      children: mergePreservedSubtrees(next, node.children) as any,
      outlineSpineOnly: false,
      hasUnresolvedChildren: next.length > 0,
    };
  });
}

/**
 * Load focused node children (or any lazy one-level) using full specialization list.
 */
export function replaceWithOneLevel(
  tree: TreeData[],
  targetTreeId: string,
  parentNode: INode,
  childById: Record<string, INode | undefined>,
): TreeData[] {
  return mapTreeAtId(tree, targetTreeId, (node) => {
    if (node.nodeId !== parentNode.id) return node;
    const next = buildOneLevelFromSpecializations(
      parentNode,
      node.id,
      childById,
    );
    return {
      ...node,
      children: mergePreservedSubtrees(next, node.children) as any,
      outlineLoadChildren: false,
      outlineSpineOnly: false,
      hasUnresolvedChildren:
        next.length > 0 || (node.children || []).length > 0,
    };
  });
}

/**
 * Replaces a row's level with its loaded children, finding the row by `treeId`
 * or, if the path was rebuilt meanwhile, by its non-category `nodeId`.
 */
export function replaceRowWithOneLevel(
  tree: TreeData[],
  treeId: string,
  nodeId: string,
  parentNode: INode,
  childById: Record<string, INode | undefined>,
  spineOnly: boolean,
): TreeData[] {
  const hasId = (nodes: TreeData[]): boolean =>
    nodes.some((n) => n.id === treeId || (!!n.children && hasId(n.children)));
  let targetId: string | null = null;
  if (hasId(tree)) targetId = treeId;
  else {
    const find = (nodes: TreeData[]): void => {
      for (const n of nodes) {
        if (targetId) return;
        if (!n.category && n.nodeId === nodeId) {
          targetId = n.id;
          return;
        }
        if (n.children) find(n.children);
      }
    };
    find(tree);
  }
  if (!targetId) return tree;
  return spineOnly
    ? replaceSpineWithOneLevel(tree, targetId, parentNode, childById)
    : replaceWithOneLevel(tree, targetId, parentNode, childById);
}

export function collectAllTreeNodeIds(
  t: TreeData[],
  into: Set<string> = new Set(),
): Set<string> {
  for (const n of t) {
    into.add(n.id);
    if (n.children) collectAllTreeNodeIds(n.children, into);
  }
  return into;
}
