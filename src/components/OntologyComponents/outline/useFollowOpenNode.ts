import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import type { TreeApi } from "react-arborist";
import type { RowAlign } from "@components/lib/outline/scroll";
import type { TreeData } from "@components/types/INode";
import type { OutlineRowData, OutlineTree, Row } from "./types";

/** Where each node's rows are, by node id: the ids of the rows from a root
 * to each row of it. A skill's row is indexed too: its nodeId is its
 * proposal's own id, so finding it opens the parent its proposal places it
 * under. */
export function buildNodePathIndex(
  treeData: OutlineRowData[],
): Map<string, string[][]> {
  const index = new Map<string, string[][]>();
  const visit = (items: OutlineRowData[], path: string[]) => {
    for (const item of items) {
      const currentPath = [...path, item.id];
      const paths = index.get(item.nodeId);
      if (paths) paths.push(currentPath);
      else index.set(item.nodeId, [currentPath]);
      if (item.children?.length) visit(item.children, currentPath);
    }
  };
  visit(treeData, []);
  return index;
}

/**
 * Keeps the outline on the node the page shows: opens the rows on the way to
 * it, selects it and scrolls it into view, once for each node the page
 * opens, and again when the tree is rebuilt for it. A node the user opened
 * from the outline itself is in view already, and is not scrolled to.
 */
export function useFollowOpenNode({
  treeRef,
  treeData,
  nodePathIndex,
  openNodeId,
  reviewMode,
  selectAlign,
  expandAncestorCategories,
  selectRow,
  ensureExpandedWithLazyLoad,
}: {
  treeRef: MutableRefObject<TreeApi<TreeData> | null | undefined>;
  treeData: OutlineRowData[];
  nodePathIndex: Map<string, string[][]>;
  openNodeId: string | null;
  reviewMode: boolean;
  selectAlign: RowAlign;
  expandAncestorCategories: boolean;
  selectRow: (treeId: string, align: RowAlign) => void;
  ensureExpandedWithLazyLoad: (node: Row) => void;
}) {
  const [firstLoad, setFirstLoad] = useState(true);
  const isTreeClickRef = useRef(false);
  const treeActivatedNodeIdRef = useRef<string | null>(null);
  const hasExpandedSuccessfully = useRef<boolean>(false);
  const pendingExpansionNodeId = useRef<string | null>(null);

  // Helper function to find all occurrences of a node by its nodeId
  const findNodesByNodeId = useCallback(
    (
      tree: OutlineTree,
      targetNodeId: string,
    ): Row[] => {
      const paths = nodePathIndex.get(targetNodeId);
      if (!paths) return [];

      const matches: Row[] = [];
      for (const path of paths) {
        const treeNode = tree.get(path[path.length - 1]);
        if (treeNode) {
          matches.push(treeNode);
        }
      }

      return matches;
    },
    [nodePathIndex],
  );

  const expandNodeById = useCallback(
    (targetNodeId: string, expandTargetNode?: boolean) => {
      if (!targetNodeId) return;

      const tree = treeRef.current as OutlineTree | null | undefined;
      if (!tree) {
        pendingExpansionNodeId.current = targetNodeId;
        return;
      }

      // Find all paths to this nodeId in the tree
      const paths = nodePathIndex.get(targetNodeId);

      if (!paths || paths.length === 0) {
        pendingExpansionNodeId.current = targetNodeId;
        return;
      }

      const shouldExpandTarget =
        expandTargetNode !== undefined ? expandTargetNode : reviewMode;

      // Expand ALL occurrences by opening all ancestors in their respective paths
      for (const path of paths) {
        // path is an array of tree-specific IDs: [rootId, ..., parentId, targetId]
        // We open every node except the target itself (which is the last element)
        for (let i = 0; i < path.length - 1; i++) {
          const ancestorId = path[i];
          tree.open(ancestorId);

          if (!expandAncestorCategories) continue;
          // Best-effort: also expand categories for this ancestor if we can get the node API
          const ancestorNode = tree.get(ancestorId);
          if (ancestorNode?.children) {
            for (const child of ancestorNode.children) {
              if (child.data.category && !child.isOpen) {
                child.open();
              }
            }
          }
        }

        if (shouldExpandTarget) {
          const targetTreeId = path[path.length - 1];
          tree.open(targetTreeId);
          const targetNode = tree.get(targetTreeId);
          if (targetNode) {
            ensureExpandedWithLazyLoad(targetNode);
            if (targetNode.children) {
              for (const child of targetNode.children) {
                // its collections, so its skills show
                if (child.data.category && !child.isOpen) {
                  child.open();
                }
              }
            }
          }
        }
      }

      hasExpandedSuccessfully.current = true;
      pendingExpansionNodeId.current = null;
    },
    [
      treeRef,
      nodePathIndex,
      expandAncestorCategories,
      reviewMode,
      ensureExpandedWithLazyLoad,
    ],
  );

  // Track whether the last navigation attempt needs to wait for new treeData.
  const expansionPendingForTreeData = useRef(false);
  // Track the node id we last scrolled/selected to. Used to distinguish a real
  // navigation (focused node changed) from an incidental treeData update caused
  // by expanding an unrelated node — we must NOT scroll in the latter case.
  const lastScrolledNodeIdRef = useRef<string | null>(null);
  // The target and the rows it was at when its ancestors were last opened.
  const expandedSignatureRef = useRef<string | null>(null);
  const lastReviewModeRef = useRef(reviewMode);
  // The tree mounts once its panel has been measured, which can be after the
  // data is here, and again if the panel was closed to nothing. A new tree
  // starts over at the open node.
  const mountedTreeRef = useRef<OutlineTree | null>(null);
  const [treeMounts, setTreeMounts] = useState(0);
  const attachTree = useCallback(
    (api: OutlineTree | null | undefined) => {
      treeRef.current = (api ?? null) as TreeApi<TreeData> | null;
      if (!api || api === mountedTreeRef.current) return;
      mountedTreeRef.current = api;
      treeActivatedNodeIdRef.current = null;
      lastScrolledNodeIdRef.current = null;
      expandedSignatureRef.current = null;
      setTreeMounts((n) => n + 1);
    },
    [treeRef],
  );

  useEffect(() => {
    const tree = treeRef.current as OutlineTree | null | undefined;

    if (!tree || !openNodeId) {
      return;
    }

    const targetNodeId = openNodeId;

    if (
      treeActivatedNodeIdRef.current &&
      treeActivatedNodeIdRef.current !== targetNodeId
    ) {
      treeActivatedNodeIdRef.current = null;
    }

    if (
      isTreeClickRef.current ||
      treeActivatedNodeIdRef.current === targetNodeId
    ) {
      hasExpandedSuccessfully.current = true;
      pendingExpansionNodeId.current = null;
      expansionPendingForTreeData.current = false;
      isTreeClickRef.current = false;
      // The node the user clicked is already in view; record it so later
      // treeData updates (e.g. expanding another node) don't re-scroll here.
      lastScrolledNodeIdRef.current = targetNodeId;
      setFirstLoad(false);
      return;
    }

    // Only scroll/select when the focused node actually changed. When this
    // effect re-fires solely because `treeData` changed (e.g. the user expanded
    // an unrelated node and its children loaded), the outline must stay where it
    // is instead of jumping back to the current node.
    const reviewModeJustActivated = reviewMode && !lastReviewModeRef.current;
    lastReviewModeRef.current = reviewMode;

    const isNewNavigation =
      lastScrolledNodeIdRef.current !== targetNodeId || reviewModeJustActivated;

    isTreeClickRef.current = false;
    setFirstLoad(false);

    // The rows the target is at. Its ancestors are opened again only on a
    // new navigation or when it turns up somewhere new; otherwise a row the
    // user closed on its path would spring open whenever any other row
    // loaded its children.
    const occurrences = nodePathIndex.get(targetNodeId);
    const signature = occurrences
      ? `${targetNodeId}|${occurrences.map((p) => p[p.length - 1]).join("|")}`
      : null;
    if (!isNewNavigation && signature === expandedSignatureRef.current) return;

    // Reset expansion tracking for this navigation
    hasExpandedSuccessfully.current = false;
    pendingExpansionNodeId.current = null;

    // Defer by one animation frame so react-arborist has had time to commit
    // the latest treeData into its internal node map before we call tree.get().
    // Without this, treeData can have updated in React state while the tree
    // API still reflects the previous render — causing findNodesByNodeId to
    // return nothing and leaving the target stuck in pendingExpansionNodeId.
    const rafId = requestAnimationFrame(() => {
      expandNodeById(targetNodeId);

      // Select and scroll to the target node
      const paths = nodePathIndex.get(targetNodeId);
      if (paths && paths.length > 0) {
        expandedSignatureRef.current = signature;
        // Select the first occurrence found
        const treeId = paths[0][paths[0].length - 1];
        if (isNewNavigation) {
          selectRow(treeId, selectAlign);
          lastScrolledNodeIdRef.current = targetNodeId;
        }
        expansionPendingForTreeData.current = false;
      } else {
        // Node still not in tree; mark pending so the retry effect can pick it up.
        expansionPendingForTreeData.current = true;
      }
    });

    return () => cancelAnimationFrame(rafId);
    // `treeData` is included so this retries after the platform reloads its
    // tree for a new focused node (e.g. returning from the navigator). The
    // first attempt can fire before the new tree arrives, which would park
    // the target id in pendingExpansionNodeId without ever retrying.
  }, [
    treeRef,
    openNodeId,
    expandNodeById,
    nodePathIndex,
    treeData,
    treeMounts,
    selectAlign,
    selectRow,
    reviewMode,
  ]);

  // Retry expansion when tab becomes visible, window gains focus, or the URL
  // hash changes. The hashchange case covers the navigator round-trip when the
  // focused node didn't change (openNodeId stable, treeData stable
  // — the main nav effect would otherwise never re-fire). Same shape as the
  // tab-visibility/focus handlers, just one more trigger.
  useEffect(() => {
    const retryExpansion = async () => {
      // If expansion hasn't succeeded yet, retry it
      if (!hasExpandedSuccessfully.current && openNodeId) {
        const nodeToExpand =
          pendingExpansionNodeId.current || openNodeId;

        await new Promise((resolve) => setTimeout(resolve, 150));

        expandNodeById(nodeToExpand);

        const tree = treeRef.current as OutlineTree | null | undefined;
        if (tree && openNodeId) {
          const targetNodes = findNodesByNodeId(tree, openNodeId);
          if (targetNodes.length > 0) {
            selectRow(targetNodes[0].id, selectAlign);
            lastScrolledNodeIdRef.current = openNodeId;
          }
        }
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        retryExpansion();
      }
    };

    const handleWindowFocus = () => {
      retryExpansion();
    };

    const handleHashChange = () => {
      // Mark expansion as not succeeded so retryExpansion will run
      hasExpandedSuccessfully.current = false;
      lastScrolledNodeIdRef.current = null;
      retryExpansion();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("hashchange", handleHashChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, [
    treeRef,
    expandNodeById,
    findNodesByNodeId,
    openNodeId,
    selectAlign,
    selectRow,
  ]);

  useEffect(() => {
    const tree = treeRef.current as OutlineTree | null | undefined;
    if (tree && treeData.length > 0 && firstLoad) {
      const rootNode = tree.get("root");

      if (rootNode) {
        rootNode.open();
      }

      setFirstLoad(false);
    }
  }, [treeRef, treeData, firstLoad]);

  /** The user opened this node from the outline: the page shows it, and the
   * outline leaves its scroll where it is. */
  const markOpenedFromOutline = useCallback((nodeId: string) => {
    isTreeClickRef.current = true;
    treeActivatedNodeIdRef.current = nodeId;
  }, []);

  return { attachTree, treeMounts, markOpenedFromOutline };
}
