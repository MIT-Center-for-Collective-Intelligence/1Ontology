import clsx from "clsx";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { NodeApi, NodeRendererProps, Tree, TreeApi } from "react-arborist";
import styles from "./drag.tree.module.css";
import KeyboardArrowRightIcon from "@mui/icons-material/KeyboardArrowRight";
import {
  Box,
  Fade,
  LinearProgress,
  Theme,
  ToggleButton,
  Tooltip,
  useTheme,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import EditOffIcon from "@mui/icons-material/EditOff";
import ChatIcon from "@mui/icons-material/Chat";
import { buildOneLevelFromSpecializations } from "@components/lib/utils/loadOutlineFromPathIds";

import { recordLogs } from "@components/lib/utils/helpers";
import {
  collection,
  doc,
  getDoc,
  getFirestore,
} from "firebase/firestore";
import { ICollection, TreeData } from "@components/types/INode";
import { NODES } from "@components/lib/firestoreClient/collections";
import { Post } from "@components/lib/utils/Post";
import { pendingWrites } from "@components/lib/utils/pendingWrites";
import { useAuth } from "../context/AuthContext";
import { FillFlexParent } from "./fill-flex-parent";
import { findNode, removeNode } from "./treeUtils";
import { userHasOntologyEditAccess } from "@components/lib/utils/helpers";
import CopyTitleButton from "./CopyTitleButton";
import { openNode, useReviewMode } from "../Review/ReviewModeContext";
import { OpenSkill, placeOpenSkill } from "@components/lib/outline/openSkill";
import {
  easeOutCubic,
  offsetForMode,
  resolveScrollMode,
  revealChildrenOffset,
  RowAlign,
} from "@components/lib/outline/scroll";

const COPY_BUTTON_CLASS = "outline-copy-button";

const INDENT_STEP = 15;
const INITIAL_LOAD_COUNT = 20;
const LOAD_MORE_COUNT = 20;
const EMPTY_SET = new Set<string>();

/** The ground the outline and its toolbar share. */
const OUTLINE_SURFACE = (theme: Theme) =>
  theme.palette.mode === "dark" ? "#2f3136" : "#eef2f7";

/** How long a scroll to a row takes. */
const GLIDE_MS = 260;
/** Rows that appear this soon after their parent opens fade in. */
const ENTER_WINDOW_MS = 450;
/** Skeleton rows wait this long for the children, so a quick or prefetched
 * read shows the rows themselves, without a flash of placeholders. */
const SKELETON_DELAY_MS = 90;
/** How long the pointer, or the keyboard focus, rests on a closed row before
 * its children are read ahead. */
const PREFETCH_INTENT_MS = 120;
/** How long after a row opens its children may still be scrolled into view
 * as they arrive. */
const REVEAL_WINDOW_MS = 2000;
/** The loading bar waits this long, so a quick navigation does not flash it. */
const PENDING_BAR_DELAY_MS = 120;

interface PaginatedTreeData extends TreeData {
  isLoadMore?: boolean;
  isLoadingPlaceholder?: boolean;
  parentId?: string;
  totalChildren?: number;
  loadedChildren?: number;
  allChildren?: TreeData[];
  isTopLoader?: boolean;
  isBottomLoader?: boolean;
  loadDirection?: "top" | "bottom";
  /** A row for a skill whose proposal belongs to this row's parent node;
   * added at render time, not part of the stored tree. Its nodeId is the
   * skill's proposal id, whose temporary node it opens. */
  skillRow?: boolean;
}

/** How many rows to show while a node's children load: one per child, and
 * one per collection that is not `main` (a category row). */
const loadingCountFor = (parent: any): number => {
  if (!parent?.specializations?.length) return 1;
  let count = 0;
  for (const collection of parent.specializations) {
    if (collection.collectionName && collection.collectionName !== "main")
      count += 1;
    else count += (collection.nodes || []).length;
  }
  return Math.max(1, count);
};

const loadingPlaceholderRows = (
  treeId: string,
  nodeId: string,
  count: number,
): PaginatedTreeData[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${treeId}-loading-${i + 1}`,
    nodeId: `${nodeId}-loading-${i + 1}`,
    name: "",
    nodeType: "loading",
    category: false,
    isLoadingPlaceholder: true,
  })) as PaginatedTreeData[];

/** A row added at render time for a proposal, not a node of the tree. */
const isProposalRow = (d: PaginatedTreeData) => !!d.skillRow;


/** The same skill can reach the outline through more than one proposal or
 * parent row, and as a node left in the ontology: keep one row, the
 * temporary one the proposal opens, and never two. */
const dedupeSkillRows = (
  nodes: PaginatedTreeData[],
  openedId?: string,
): PaginatedTreeData[] => {
  const bySkill = new Map<string, PaginatedTreeData>();
  const removed = new Set<PaginatedTreeData>();
  const isSkill = (row: PaginatedTreeData) =>
    !!row.skillRow || !!row.name?.startsWith("(AI skill)");
  const visit = (rows: PaginatedTreeData[]) => {
    for (const row of rows) {
      if (isSkill(row)) {
        const key = row.name
          .replace(/^\(AI skill\)\s*/, "")
          .replace(/[\s​-‍﻿]+/g, "")
          .toLowerCase();
        const prev = bySkill.get(key);
        if (!prev) bySkill.set(key, row);
        else {
          const keepRow =
            (!!row.skillRow && !prev.skillRow) ||
            (row.nodeId === openedId && prev.nodeId !== openedId);
          if (keepRow) {
            removed.add(prev);
            bySkill.set(key, row);
          } else removed.add(row);
        }
      }
      if (row.children) visit(row.children as PaginatedTreeData[]);
    }
  };
  visit(nodes);
  const prune = (rows: PaginatedTreeData[]): PaginatedTreeData[] =>
    rows
      .map((row) => {
        if (row.children)
          row.children = prune(row.children as PaginatedTreeData[]);
        return row;
      })
      .filter((row) => !removed.has(row));
  return prune(nodes);
};

type Row = NodeApi<PaginatedTreeData>;

/**
 * A function with one identity for the life of the component that always
 * runs the latest `fn`. react-arborist rebuilds its whole node tree, and
 * re-renders every row, whenever a prop it gets changes identity, so the
 * callbacks given to it must not change.
 */
function useStableCallback<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** TreeApi.select() also jumps the list to the row at once. The outline
 * glides there itself, so it selects with that jump turned off. */
function selectWithoutScroll(tree: TreeApi<PaginatedTreeData>, treeId: string) {
  tree.openParents(treeId);
  const api = tree as any;
  api.scrollTo = () => undefined;
  try {
    tree.select(treeId);
  } finally {
    delete api.scrollTo;
  }
}

/** What a row does when it is used. These keep one identity. */
type RowActions = {
  toggle: (node: Row) => void;
  loadMore: (treeId: string) => void;
  hoverStart: (node: Row) => void;
  hoverEnd: () => void;
  /** Whether a row appearing now under `parentId` fades in. */
  isEntering: (parentId: string | undefined) => boolean;
};

/** What the rows show that is not in their data. */
type RowState = {
  activeNodeId: string | null;
  pulse: { nodeId: string; key: number } | null;
  loadingIds: Set<string>;
  nodesWithComments: Set<string>;
  specializationNumsUnder: { [key: string]: number };
  showCopyButton: boolean;
  actions: RowActions;
};

const RowContext = createContext<RowState | null>(null);

function OutlineView({
  treeViewData,
  setSnackbarMessage,
  nodes,
  currentVisibleNode,
  setCurrentVisibleNode,
  fetchNode,
  onOpenNodesTree,
  treeRef,
  treeType,
  specializationNumsUnder,
  appName,
  onInstantTreeUpdate,
  onExpandEllipsis,
  onOutlineNodeOpen,
  onOutlineNodePrefetch,
  nodesWithComments = EMPTY_SET,
  searchTerm = "",
  selectAlign = "auto",
  showCopyButton = false,
  expandAncestorCategories = true,
  pulse = null,
  pendingNodeId = null,
}: {
  treeViewData: any;
  setSnackbarMessage: any;
  nodes: any;
  currentVisibleNode: any;
  setCurrentVisibleNode?: (node: any | ((prev: any) => any)) => void;
  fetchNode?: (nodeId: string, force?: boolean) => Promise<any>;
  onOpenNodesTree: any;
  treeRef: any;
  treeType?: string;
  specializationNumsUnder: { [key: string]: number };
  appName: string;
  onInstantTreeUpdate?: (
    updateFn: (treeData: TreeData[]) => TreeData[],
  ) => void;
  onExpandEllipsis?: (ellipsisNodeId: string) => void;
  onOutlineNodeOpen?: (node: NodeApi<PaginatedTreeData>) => Promise<void>;
  /** Reads a closed row's children ahead, when the pointer or the keyboard
   * focus rests on it, so opening it shows them at once. */
  onOutlineNodePrefetch?: (row: TreeData) => void;
  nodesWithComments?: Set<string>;
  searchTerm?: string;
  selectAlign?: RowAlign;
  /** Shows a "copy title" button on hovered rows (and on the selected row). */
  showCopyButton?: boolean;
  expandAncestorCategories?: boolean;
  pulse?: { nodeId: string; key: number } | null;
  /** The node the outline is on its way to, while it or its path loads. */
  pendingNodeId?: string | null;
}) {
  const db = getFirestore();
  const [{ user }] = useAuth();
  const theme = useTheme();
  const reviewMode = useReviewMode();
  const [treeData, setTreeData] = useState<PaginatedTreeData[]>([]);
  const [editEnabled, setEditEnabled] = useState(false);
  const [firstLoad, setFirstLoad] = useState(true);
  const [loadingStates, setLoadingStates] = useState<Set<string>>(new Set());
  // Rows whose children are being read, kept in step with the reads
  // themselves: loadingStates reaches the rows a render later.
  const inFlightRef = useRef(new Set<string>());
  const containerRef = useRef<HTMLDivElement>(null);
  const isDarkMode = theme.palette.mode === "dark";
  const getTree = () =>
    treeRef.current as TreeApi<PaginatedTreeData> | null | undefined;

  const treeThemeVars = useMemo(
    () => ({
      "--tree-surface": isDarkMode ? "#2f3136" : "#eef2f7",
      "--tree-active-bg": isDarkMode
        ? "rgba(76, 175, 80, 0.16)"
        : "rgba(76, 175, 80, 0.12)",
      "--tree-active-hover-bg": isDarkMode
        ? "rgba(76, 175, 80, 0.2)"
        : "rgba(76, 175, 80, 0.16)",
      // The border around the open row. White does not show on the light
      // surface, so light mode uses the row's green.
      "--tree-active-ring": isDarkMode
        ? "rgba(255, 255, 255, 0.7)"
        : "rgba(76, 175, 80, 0.55)",
      "--tree-hover-bg": isDarkMode
        ? "rgba(255,255,255,0.05)"
        : "rgba(0,0,0,0.04)",
      "--tree-primary-text": theme.palette.text.primary,
      "--tree-secondary-text": theme.palette.text.secondary,
      "--tree-category-text": isDarkMode ? "#f5a742" : "#b45f06",
      // Skill rows: light lavender, apart from nodes and the orange O*Net rows.
      "--tree-skill-text": isDarkMode ? "#c4b5fd" : "#7c3aed",
      // Activities proposed by a skill, not in the ontology yet: green.
      "--tree-new-text": isDarkMode ? "#3fb950" : "#1a7f37",
      "--tree-skeleton-bg": isDarkMode
        ? "rgba(255,255,255,0.08)"
        : "rgba(0,0,0,0.08)",
      "--tree-skeleton-shine": isDarkMode
        ? "rgba(255,255,255,0.15)"
        : "rgba(0,0,0,0.13)",
      // The keyboard focus, shown only while the keyboard is in use.
      "--tree-focus-ring": isDarkMode
        ? "rgba(144, 202, 249, 0.8)"
        : "rgba(25, 118, 210, 0.65)",
    }),
    [isDarkMode, theme.palette.text.primary, theme.palette.text.secondary],
  );
  const setNodeChildrenOptimistic = useCallback(
    (targetTreeId: string, children: TreeData[]) => {
      if (!onInstantTreeUpdate) return;
      const mapAtId = (nodes: TreeData[]): TreeData[] => {
        return nodes.map((n) => {
          if (n.id === targetTreeId) {
            return { ...n, children };
          }
          if (n.children) {
            return { ...n, children: mapAtId(n.children) };
          }
          return n;
        });
      };
      onInstantTreeUpdate((prev) => mapAtId(prev));
    },
    [onInstantTreeUpdate],
  );

  // Rows under these parents fade in when they appear, until the time kept
  // here: the children of a row just opened, and the rows that replace its
  // placeholders when its children arrive.
  const enteringRef = useRef(new Map<string, number>());
  const markEntering = useCallback((treeId: string) => {
    enteringRef.current.set(treeId, performance.now() + ENTER_WINDOW_MS);
  }, []);
  const isEntering = useCallback((parentId: string | undefined) => {
    if (!parentId) return false;
    const until = enteringRef.current.get(parentId);
    if (until === undefined) return false;
    if (performance.now() <= until) return true;
    enteringRef.current.delete(parentId);
    return false;
  }, []);

  const ensureExpandedWithLazyLoad = useStableCallback((node: Row) => {
    if (!node.isInternal) return;

    // Expand immediately (no waiting on network).
    if (!node.isOpen) node.open();

    const needOutline =
      onOutlineNodeOpen &&
      (node.data.outlineSpineOnly || node.data.outlineLoadChildren);

    if (!needOutline) return;
    const treeId = node.data.id;
    if (inFlightRef.current.has(treeId)) return;
    inFlightRef.current.add(treeId);

    // Prefer rendering known specialization titles immediately (if present)
    // instead of skeleton rows. The outline fetch still runs, to upgrade
    // node types and lazy flags.
    if (
      (node.data.children || []).filter(
        (c) => !isProposalRow(c as PaginatedTreeData),
      ).length === 0
    ) {
      const parent = (nodes as any)?.[node.data.nodeId];
      let optimisticChildren: TreeData[] = [];
      if (parent?.specializations?.length) {
        const childById: Record<string, any> = { ...(nodes as any) };
        for (const c of parent.specializations || []) {
          for (const link of c.nodes || []) {
            if (!childById[link.id]) {
              childById[link.id] = {
                id: link.id,
                title: link.title ?? link.id,
                // Best-effort; the outline fetch will replace with real nodeType.
                nodeType: "group",
              };
            }
          }
        }
        optimisticChildren = buildOneLevelFromSpecializations(
          parent,
          treeId,
          childById,
        );
      }
      if (optimisticChildren.length > 0) {
        setNodeChildrenOptimistic(treeId, optimisticChildren);
      } else {
        // Skeleton rows, as many as the node has children, once the read
        // has taken longer than SKELETON_DELAY_MS.
        let skeletonCount = loadingCountFor(parent);
        let skeletonShown = false;
        const showSkeleton = () => {
          if (!inFlightRef.current.has(treeId)) return;
          skeletonShown = true;
          setNodeChildrenOptimistic(
            treeId,
            loadingPlaceholderRows(treeId, node.data.nodeId, skeletonCount),
          );
        };
        window.setTimeout(showSkeleton, SKELETON_DELAY_MS);
        // The parent is not cached: read it, to show as many skeleton rows
        // as it has children instead of one.
        if (!parent && fetchNode) {
          fetchNode(node.data.nodeId)
            .then((full) => {
              if (!full) return;
              skeletonCount = loadingCountFor(full);
              if (skeletonShown) showSkeleton();
            })
            .catch(() => undefined);
        }
      }
    }

    setLoadingStates((s) => new Set(s).add(treeId));
    Promise.resolve(onOutlineNodeOpen!(node))
      .catch((err) => console.error(err))
      .finally(() => {
        inFlightRef.current.delete(treeId);
        // The rows that replace the placeholders fade in too.
        markEntering(treeId);
        setLoadingStates((s) => {
          const n = new Set(s);
          n.delete(treeId);
          return n;
        });
      });
  });

  const [paginationState, setPaginationState] = useState<Map<string, number>>(
    new Map(),
  );
  const [focusedWindowState, setFocusedWindowState] = useState<
    Map<string, { startIndex: number; endIndex: number }>
  >(new Map());
  const isTreeClickRef = useRef(false);
  const treeActivatedNodeIdRef = useRef<string | null>(null);
  const hasExpandedSuccessfully = useRef<boolean>(false);
  const pendingExpansionNodeId = useRef<string | null>(null);

  // The skill whose proposal is open, if any, shown as a temporary row under
  // the parent its proposal places it under (lib/outline/openSkill). That is
  // the temporary node's primaryParentId, the parent the page loads the path
  // through. Not shown while the outline is edited, so drag-and-drop only
  // counts real nodes.
  const openSkillNode = currentVisibleNode as any;
  const openSkillId: string | null =
    openSkillNode?._skillProposal && openSkillNode.primaryParentId
      ? openSkillNode.id
      : null;
  const openSkillTitle: string = openSkillId ? openSkillNode.title || "" : "";
  const openSkillParentId: string | null = openSkillId
    ? openSkillNode.primaryParentId
    : null;
  // Memoized on plain values: a new object on every render would rebuild the
  // tree, set it as state, and render again, without end.
  const openSkill = useMemo<OpenSkill | null>(
    () =>
      openSkillId && openSkillParentId && !editEnabled
        ? { id: openSkillId, title: openSkillTitle, parentId: openSkillParentId }
        : null,
    [openSkillId, openSkillTitle, openSkillParentId, editEnabled],
  );
  const processTreeData = useCallback(
    (data: TreeData[]): PaginatedTreeData[] =>
      data.map((node) => {
        const processedNode: PaginatedTreeData = {
          ...node,
          allChildren: node.children ? [...node.children] : undefined,
        };

        // Always assign a children array (empty) so react-arborist classifies every node as a drop target
        processedNode.children = node.children ? [...node.children] : [];

        if (processedNode.children.length > 0) {
          processedNode.children = processTreeData(processedNode.children);
        }

        return processedNode;
      }),
    [],
  );

  const handleLoadMore = useCallback(
    (loadMoreNodeId: string) => {
      const loadMoreNode = findNode(
        treeData,
        loadMoreNodeId,
      ) as PaginatedTreeData;
      if (!loadMoreNode) return;

      // Check if this is a filtered ellipsis node
      const isFilteredEllipsis =
        loadMoreNode.isLoadMore &&
        (loadMoreNode as any).hiddenNodesCount !== undefined &&
        !loadMoreNode.parentId;

      if (isFilteredEllipsis && onExpandEllipsis) {
        onExpandEllipsis(loadMoreNodeId);
        return;
      }

      // Pagination logic for normal load-more nodes (for unclassified nodes).
      // The rows are in memory already, so they are shown at once.
      if (!loadMoreNode.parentId) return;

      if (loadMoreNode.isTopLoader || loadMoreNode.isBottomLoader) {
        const parentNode = findNode(
          treeData,
          loadMoreNode.parentId!,
        ) as PaginatedTreeData;
        if (!parentNode?.allChildren) return;

        const currentWindow =
          focusedWindowState.get(loadMoreNode.parentId!) ||
          (() => {
            const focusedIndex = parentNode.allChildren!.findIndex(
              (child) => child.nodeId === currentVisibleNode?.id,
            );
            const startIndex = Math.max(
              0,
              focusedIndex - Math.floor(INITIAL_LOAD_COUNT / 2),
            );
            const endIndex = Math.min(
              parentNode.allChildren!.length,
              startIndex + INITIAL_LOAD_COUNT,
            );
            return { startIndex, endIndex };
          })();

        let newStartIndex = currentWindow.startIndex;
        let newEndIndex = currentWindow.endIndex;

        if (loadMoreNode.isTopLoader) {
          newStartIndex = Math.max(
            0,
            currentWindow.startIndex - LOAD_MORE_COUNT,
          );
        } else if (loadMoreNode.isBottomLoader) {
          newEndIndex = Math.min(
            parentNode.allChildren!.length,
            currentWindow.endIndex + LOAD_MORE_COUNT,
          );
        }

        setFocusedWindowState((prev) => {
          const newState = new Map(prev);
          newState.set(loadMoreNode.parentId!, {
            startIndex: newStartIndex,
            endIndex: newEndIndex,
          });
          return newState;
        });
      } else {
        const currentLoaded = loadMoreNode.loadedChildren || INITIAL_LOAD_COUNT;
        const newLoadedCount = currentLoaded + LOAD_MORE_COUNT;

        setPaginationState((prev) => {
          const newState = new Map(prev);
          newState.set(loadMoreNode.parentId!, newLoadedCount);
          return newState;
        });
      }
    },
    [treeData, onExpandEllipsis, currentVisibleNode?.id, focusedWindowState],
  );

  useEffect(() => {
    // Use tree data from current node's nodeTreeData field
    setTreeData(
      dedupeSkillRows(
        placeOpenSkill(processTreeData(treeViewData), openSkill),
        openSkill?.id,
      ),
    );
  }, [treeViewData, processTreeData, openSkill]);

  const nodePathIndex = useMemo(() => {
    const index = new Map<string, string[][]>();

    const visit = (items: PaginatedTreeData[], path: string[]) => {
      for (const item of items) {
        // A skill's row is indexed too: its nodeId is its proposal's own id,
        // so finding it opens the parent its proposal places it under.
        const currentPath = [...path, item.id];
        const paths = index.get(item.nodeId);
        if (paths) {
          paths.push(currentPath);
        } else {
          index.set(item.nodeId, [currentPath]);
        }

        if (item.children?.length) {
          visit(item.children as PaginatedTreeData[], currentPath);
        }
      }
    };

    visit(treeData, []);
    return index;
  }, [treeData]);

  // The open node's path reloads on every navigation, but when its row is
  // here already (a click in the outline) there is nothing to wait for.
  const showPendingBar =
    !!pendingNodeId &&
    !(
      pendingNodeId === currentVisibleNode?.id &&
      nodePathIndex.has(pendingNodeId)
    );

  // Helper function to find all occurrences of a node by its nodeId
  const findNodesByNodeId = useCallback(
    (
      tree: TreeApi<PaginatedTreeData>,
      targetNodeId: string,
    ): NodeApi<PaginatedTreeData>[] => {
      const paths = nodePathIndex.get(targetNodeId);
      if (!paths) return [];

      const matches: NodeApi<PaginatedTreeData>[] = [];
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

      const tree = treeRef.current;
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


  // ── Scrolling ──
  // The outline scrolls by itself in three cases: to the node the page opens,
  // to a pulsed row, and down to show the children of a row the user opens.
  // Each scroll glides; anything the user does with the pointer, wheel or
  // keys stops it.
  const glideFrameRef = useRef<number | null>(null);
  const scrollTokenRef = useRef(0);
  const pendingRevealRef = useRef<{ treeId: string; until: number } | null>(
    null,
  );

  const stopGlide = useCallback(() => {
    if (glideFrameRef.current !== null) {
      cancelAnimationFrame(glideFrameRef.current);
    }
    glideFrameRef.current = null;
  }, []);

  /** The user scrolled, clicked or pressed a key: what they do wins over a
   * scroll the outline started. */
  const yieldToUser = useCallback(() => {
    stopGlide();
    scrollTokenRef.current += 1;
    pendingRevealRef.current = null;
  }, [stopGlide]);

  /** Scrolls the list to `target()`, read again on each frame, so a row that
   * moves while rows open above it is still where the scroll ends. */
  const glideTo = useCallback(
    (el: HTMLElement, target: () => number | null) => {
      stopGlide();
      const clamp = (v: number) =>
        Math.max(0, Math.min(el.scrollHeight - el.clientHeight, v));
      const first = target();
      if (first === null) return;
      const goal = clamp(first);
      const distance = goal - el.scrollTop;
      if (Math.abs(distance) < 1) return;
      if (prefersReducedMotion()) {
        el.scrollTop = goal;
        return;
      }
      // A long way is jumped but for its last screen: the rows passed on the
      // way are not worth watching.
      let from = el.scrollTop;
      if (Math.abs(distance) > el.clientHeight * 2) {
        from = goal - Math.sign(distance) * el.clientHeight;
        el.scrollTop = from;
      }
      const startedAt = performance.now();
      const frame = (now: number) => {
        const to = target();
        if (to === null) {
          glideFrameRef.current = null;
          return;
        }
        const p = Math.min(1, (now - startedAt) / GLIDE_MS);
        el.scrollTop = from + (clamp(to) - from) * easeOutCubic(p);
        glideFrameRef.current = p < 1 ? requestAnimationFrame(frame) : null;
      };
      glideFrameRef.current = requestAnimationFrame(frame);
    },
    [stopGlide],
  );

  /** Glides a row into view. It waits two frames first, so rows opened
   * above it in the same step have reached the list. */
  const scrollRowIntoView = useCallback(
    (treeId: string, align: RowAlign) => {
      const token = ++scrollTokenRef.current;
      let tries = 0;
      const begin = () => {
        if (token !== scrollTokenRef.current) return;
        const tree = treeRef.current as TreeApi<PaginatedTreeData> | null;
        const el = tree?.listEl.current;
        if (!tree || !el) return;
        const index = tree.idToIndex[treeId];
        if (index === undefined) {
          if (++tries < 40) requestAnimationFrame(begin);
          return;
        }
        const rowHeight = tree.rowHeight;
        const padding = tree.props.paddingTop ?? 0;
        const mode = resolveScrollMode(
          padding + index * rowHeight,
          rowHeight,
          { top: el.scrollTop, height: el.clientHeight },
          align,
        );
        if (mode === "none") return;
        glideTo(el, () => {
          const i = tree.idToIndex[treeId];
          return i === undefined
            ? null
            : offsetForMode(mode, padding + i * rowHeight, rowHeight, el.clientHeight);
        });
      };
      requestAnimationFrame(() => requestAnimationFrame(begin));
    },
    [treeRef, glideTo],
  );

  /** Selects a row, as a click would, and glides it into view. */
  const selectRow = useCallback(
    (treeId: string, align: RowAlign) => {
      const tree = treeRef.current as TreeApi<PaginatedTreeData> | null;
      if (!tree) return;
      selectWithoutScroll(tree, treeId);
      scrollRowIntoView(treeId, align);
    },
    [treeRef, scrollRowIntoView],
  );

  /** Scrolls down to show the children of the row asked for by
   * requestReveal, as far as they fit without the row leaving the top. */
  const runReveal = useCallback(() => {
    const pending = pendingRevealRef.current;
    if (!pending) return;
    if (performance.now() > pending.until) {
      pendingRevealRef.current = null;
      return;
    }
    const tree = treeRef.current as TreeApi<PaginatedTreeData> | null;
    const el = tree?.listEl.current;
    if (!tree || !el) return;
    const index = tree.idToIndex[pending.treeId];
    if (index === undefined) return;
    const parent = tree.visibleNodes[index];
    if (!parent?.isOpen) return;
    let end = index + 1;
    while (
      end < tree.visibleNodes.length &&
      tree.visibleNodes[end].level > parent.level
    ) {
      end += 1;
    }
    if (end === index + 1) return;
    const rowHeight = tree.rowHeight;
    const padding = tree.props.paddingTop ?? 0;
    const view = { top: el.scrollTop, height: el.clientHeight };
    const target = revealChildrenOffset(
      padding + index * rowHeight,
      padding + end * rowHeight,
      rowHeight,
      view,
    );
    if (target > view.top + 1) glideTo(el, () => target);
  }, [treeRef, glideTo]);

  /** Shows a just-opened row's children: now, and again as they load. */
  const requestReveal = useCallback(
    (treeId: string) => {
      pendingRevealRef.current = {
        treeId,
        until: performance.now() + REVEAL_WINDOW_MS,
      };
      requestAnimationFrame(() => requestAnimationFrame(runReveal));
    },
    [runReveal],
  );

  // Children that arrive later (a lazy read) are revealed when they land.
  useEffect(() => {
    if (!pendingRevealRef.current) return;
    requestAnimationFrame(() => requestAnimationFrame(runReveal));
  }, [treeData, runReveal]);

  const lastPulseKeyRef = useRef<number | null>(null);
  useEffect(() => {
    if (!pulse || lastPulseKeyRef.current === pulse.key) return;
    lastPulseKeyRef.current = pulse.key;
    const path = nodePathIndex.get(pulse.nodeId)?.[0];
    if (path) scrollRowIntoView(path[path.length - 1], "center");
  }, [pulse, nodePathIndex, scrollRowIntoView]);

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
  // data is here, and again if the panel was closed to nothing. A new tree has
  // every row closed, so it starts over at the open node.
  const mountedTreeRef = useRef<TreeApi<PaginatedTreeData> | null>(null);
  const [treeMounts, setTreeMounts] = useState(0);
  const attachTree = useCallback(
    (api: TreeApi<PaginatedTreeData> | null | undefined) => {
      treeRef.current = api ?? null;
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
    const tree = treeRef.current;

    if (!tree || !currentVisibleNode?.id) {
      return;
    }

    const targetNodeId = currentVisibleNode.id;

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
    currentVisibleNode?.id,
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
  // focused node didn't change (currentVisibleNode.id stable, treeData stable
  // — the main nav effect would otherwise never re-fire). Same shape as the
  // tab-visibility/focus handlers, just one more trigger.
  useEffect(() => {
    const retryExpansion = async () => {
      // If expansion hasn't succeeded yet, retry it
      if (!hasExpandedSuccessfully.current && currentVisibleNode?.id) {
        const nodeToExpand =
          pendingExpansionNodeId.current || currentVisibleNode.id;

        await new Promise((resolve) => setTimeout(resolve, 150));

        expandNodeById(nodeToExpand);

        const tree = treeRef.current;
        if (tree && currentVisibleNode?.id) {
          const targetNodes = findNodesByNodeId(tree, currentVisibleNode.id);
          if (targetNodes.length > 0) {
            selectRow(targetNodes[0].id, selectAlign);
            lastScrolledNodeIdRef.current = currentVisibleNode.id;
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
    currentVisibleNode?.id,
    selectAlign,
    selectRow,
  ]);

  useEffect(() => {
    const tree = treeRef.current;
    if (tree && treeData.length > 0 && firstLoad) {
      const rootNode = tree.get("root");

      if (rootNode) {
        rootNode.open();
      }

      setFirstLoad(false);
    }
  }, [treeRef, treeData, firstLoad]);

  const handleMove = async (args: {
    dragIds: string[];
    dragNodes: NodeApi<PaginatedTreeData>[];
    parentId: string | null;
    parentNode: NodeApi<PaginatedTreeData> | null;
    index: number;
  }) => {
    try {
      if (!editEnabled || !user?.uname) return;

      // Fetch from Firestore if the node isn't in the relatedNodes cache
      const ensureNodeDoc = async (nodeId: string): Promise<any | null> => {
        if (nodes[nodeId]) return nodes[nodeId];
        try {
          const snap = await getDoc(doc(collection(db, NODES), nodeId));
          if (!snap.exists()) return null;
          return { id: snap.id, ...snap.data() };
        } catch (e) {
          console.error("ensureNodeDoc failed for", nodeId, e);
          return null;
        }
      };

      const draggedNodes = args.dragNodes.map((node) => node.data);
      if (draggedNodes[0].isLoadMore) {
        return;
      }

      const fromParents: any = args.dragNodes.map(
        (node) =>
          node.parent?.data || { id: "root", name: "Root", nodeType: null },
      );
      const toParent: any = args.parentNode?.data || {
        id: "root",
        name: "Root",
        nodeType: null,
      };

      const differentNodeType = draggedNodes.some(
        (n) => n.nodeType !== toParent.nodeType,
      );

      if (
        differentNodeType ||
        toParent.id === "root" ||
        toParent.isLoadMore ||
        fromParents[0].id === "__REACT_ARBORIST_INTERNAL_ROOT__"
      ) {
        return;
      }

      // A collection can't be nested inside another collection — reject before
      // the instant edit so the tree doesn't briefly show the nesting.
      if (draggedNodes[0].category && toParent.category) {
        setSnackbarMessage(
          "Collections can't be placed inside another collection.",
        );
        return;
      }

      // Drop pagination/loading fields and keep lazy flags so chevrons persist after edits
      const cleanTreeData = (data: PaginatedTreeData[]): TreeData[] => {
        return data
          .filter((node) => !node.isLoadMore && !node.isLoadingPlaceholder)
          .map((node) => {
            const {
              isLoadMore,
              isLoadingPlaceholder,
              parentId,
              totalChildren,
              loadedChildren,
              allChildren,
              isTopLoader,
              isBottomLoader,
              loadDirection,
              children,
              ...rest
            } = node;
            return {
              ...rest,
              children: children
                ? cleanTreeData(children as PaginatedTreeData[])
                : undefined,
            } as TreeData;
          });
      };

      // Snapshot the tree (deep — the instant edit splices shared nested
      // children arrays) and the viewed node, so a rejected write rolls back.
      const prevTreeData: PaginatedTreeData[] = JSON.parse(
        JSON.stringify(treeData),
      );
      const prevVisible = currentVisibleNode;
      const revert = () => {
        setTreeData(prevTreeData);
        if (onInstantTreeUpdate) {
          onInstantTreeUpdate(() => cleanTreeData(prevTreeData));
        }
        if (prevVisible && setCurrentVisibleNode) {
          setCurrentVisibleNode((cur: any) =>
            cur && cur.id === prevVisible.id ? prevVisible : cur,
          );
        }
      };

      // Local update for immediate visual feedback
      const newData = [...treeData];

      // Find dragged node's current visual position before removing it.
      // Match by tree `id` (unique): category rows all share the owning node's
      // `nodeId`, so matching on nodeId would resolve the wrong row.
      let draggedNodeVisualIndex = -1;
      if (args.parentNode?.children && args.dragNodes[0]) {
        for (let i = 0; i < args.parentNode.children.length; i++) {
          if (
            args.parentNode.children[i].data.id === args.dragNodes[0].data.id
          ) {
            draggedNodeVisualIndex = i;
            break;
          }
        }
      }

      // Remove node
      args.dragNodes.forEach((node) => {
        removeNode(newData, node.data.id);
      });

      // Calculate correct index for local update
      let localTargetIndex = args.index;
      if (args.parentNode?.children) {
        localTargetIndex = args.index;

        // When dragging down: removal shifts positions after the dragged node
        // When dragging up: removal doesn't affect positions before the dragged node
        if (
          draggedNodeVisualIndex >= 0 &&
          draggedNodeVisualIndex < args.index
        ) {
          localTargetIndex--; // adjust shift
        }
      }

      const targetParent = args.parentId
        ? findNode(newData, args.parentId)
        : { children: newData };

      args.dragNodes.forEach((node) => {
        targetParent?.children?.splice(localTargetIndex, 0, node.data);
      });
      setTreeData(newData);

      if (onInstantTreeUpdate) {
        onInstantTreeUpdate(() => cleanTreeData(newData));
      }

      // Collection reorder: sort endpoint
      if (draggedNodes[0].category) {
        // The owning node — args.parentId is a tree id, not the Firestore id.
        const parentNodeId = args.parentNode?.data?.nodeId;
        if (!parentNodeId) return;
        const nodeData = await ensureNodeDoc(parentNodeId);
        if (!nodeData) {
          revert();
          setSnackbarMessage("Could not load parent node; reorder not saved.");
          return;
        }
        const specializations: ICollection[] = JSON.parse(
          JSON.stringify(nodeData.specializations),
        );

        // Put the stored collections in the new visual order of the category
        // rows, keeping each collection's nodes as-is. "main" goes where its
        // direct children appear; any collection without a row is added at the
        // end so none are lost.
        const owningChildren = (targetParent?.children ||
          []) as PaginatedTreeData[];
        const order: string[] = [];
        let mainPlaced = false;
        for (const child of owningChildren) {
          if (child.category) {
            order.push((child.name || "").replace(/^\[|\]$/g, ""));
          } else if (!child.isLoadMore && !mainPlaced) {
            order.push("main");
            mainPlaced = true;
          }
        }
        const byName = new Map(
          specializations.map((c) => [c.collectionName, c]),
        );
        const newSpecializations: ICollection[] = [];
        for (const name of order) {
          const c = byName.get(name);
          if (c) {
            newSpecializations.push(c);
            byName.delete(name);
          }
        }
        for (const c of byName.values()) newSpecializations.push(c);

        if (setCurrentVisibleNode && currentVisibleNode?.id === parentNodeId) {
          setCurrentVisibleNode((prev: any) =>
            prev && prev.id === parentNodeId
              ? { ...prev, specializations: newSpecializations }
              : prev,
          );
        }

        pendingWrites.start(parentNodeId, "specializations");
        try {
          await Post("/nodes/hierarchy/sort", {
            nodeId: parentNodeId,
            side: "specializations",
            value: newSpecializations,
            sortType: "collections",
            ...(appName ? { appName } : {}),
          });
        } catch (error: any) {
          revert();
          setSnackbarMessage(
            `Failed to reorder collections: ${
              (typeof error === "string" ? error : error?.message) ||
              "Please try again."
            }`,
          );
          recordLogs({
            type: "error",
            error: JSON.stringify({
              name: error?.name,
              message: typeof error === "string" ? error : error?.message,
              stack: error?.stack,
            }),
            at: "handleMove/sort-collections",
          });
        } finally {
          pendingWrites.end(parentNodeId, "specializations");
        }
        return;
      }

      if (toParent.nodeId === fromParents[0].nodeId) {
        const nodeData = await ensureNodeDoc(toParent.nodeId);
        if (!nodeData) {
          revert();
          setSnackbarMessage("Could not load parent node; reorder not saved.");
          return;
        }

        let from = "main";
        if (fromParents[0].category) {
          from = fromParents[0].name.replace(/^\[|\]$/g, "");
        }
        let to = "main";
        if (toParent.category) {
          to = toParent.name.replace(/^\[|\]$/g, "");
        }

        const specializations: ICollection[] = JSON.parse(
          JSON.stringify(nodeData.specializations),
        );
        const fromCollectionIdx = specializations.findIndex(
          (s) => s.collectionName === from,
        );
        const toCollectionIdx = specializations.findIndex(
          (s) => s.collectionName === to,
        );
        if (fromCollectionIdx === -1 || toCollectionIdx === -1) {
          revert();
          return;
        }

        if (from === to) {
          // SAME COLLECTION REORDERING
          const currentIndex = specializations[
            fromCollectionIdx
          ].nodes.findIndex((n) => n.id === draggedNodes[0].nodeId);
          if (currentIndex === -1) {
            revert();
            return;
          }
          const [movedNode] = specializations[fromCollectionIdx].nodes.splice(
            currentIndex,
            1,
          );

          let visualIndex = -1;
          if (args.parentNode?.children) {
            for (let i = 0; i < args.parentNode.children.length; i++) {
              if (
                args.parentNode.children[i].data.nodeId ===
                draggedNodes[0].nodeId
              ) {
                visualIndex = i;
                break;
              }
            }
          }

          let categoryCount = 0;
          if (args.parentNode?.children) {
            for (
              let i = 0;
              i < args.index && i < args.parentNode.children.length;
              i++
            ) {
              const child = args.parentNode.children[i];
              if (child.data.category || child.data.isLoadMore) {
                categoryCount++;
              }
            }
          }

          let firestoreSpliceIndex = args.index - categoryCount;
          if (visualIndex >= 0 && visualIndex < args.index) {
            firestoreSpliceIndex--; // dragging down is adjusted for shifted array
          }
          specializations[fromCollectionIdx].nodes.splice(
            firestoreSpliceIndex,
            0,
            movedNode,
          );
        } else {
          // CROSS COLLECTION
          specializations[fromCollectionIdx].nodes = specializations[
            fromCollectionIdx
          ].nodes.filter((n) => n.id !== draggedNodes[0].nodeId);

          let categoryCount = 0;
          if (args.parentNode?.children) {
            for (
              let i = 0;
              i < args.index && i < args.parentNode.children.length;
              i++
            ) {
              const child = args.parentNode.children[i];
              if (child.data.category || child.data.isLoadMore) {
                categoryCount++;
              }
            }
          }
          const toFirestoreIndex = args.index - categoryCount;
          specializations[toCollectionIdx].nodes.splice(toFirestoreIndex, 0, {
            id: draggedNodes[0].nodeId,
            title: nodes[draggedNodes[0].nodeId]?.title ?? "",
          });
        }

        if (setCurrentVisibleNode && currentVisibleNode?.id === toParent.nodeId) {
          setCurrentVisibleNode((prev: any) =>
            prev && prev.id === toParent.nodeId
              ? { ...prev, specializations }
              : prev,
          );
        }

        pendingWrites.start(toParent.nodeId, "specializations");
        try {
          await Post("/nodes/hierarchy/sort", {
            nodeId: toParent.nodeId,
            side: "specializations",
            value: specializations,
            sortType: "elements",
            ...(appName ? { appName } : {}),
          });
        } catch (error: any) {
          revert();
          setSnackbarMessage(
            `Failed to reorder: ${
              (typeof error === "string" ? error : error?.message) ||
              "Please try again."
            }`,
          );
          recordLogs({
            type: "error",
            error: JSON.stringify({
              name: error?.name,
              message: typeof error === "string" ? error : error?.message,
              stack: error?.stack,
            }),
            at: "handleMove/sort-elements",
          });
        } finally {
          pendingWrites.end(toParent.nodeId, "specializations");
        }
        return;
      }

      // ── Cross-parent relocation → move endpoint ──
      const generalizationId = fromParents[0].nodeId;
      const specializationId = draggedNodes[0].nodeId;
      const toCollectionName = toParent.category
        ? toParent.name.replace(/^\[|\]$/g, "")
        : "main";

      pendingWrites.start(specializationId, "generalizations");
      try {
        await Post("/nodes/hierarchy/move", {
          nodeId: specializationId,
          fromParentId: generalizationId,
          toParentId: toParent.nodeId,
          toCollectionName,
          ...(appName ? { appName } : {}),
        });
        setSnackbarMessage(
          `Node${draggedNodes.length > 1 ? "s" : ""} has been moved to ${toParent.name}`,
        );
        // If the detail panel shows one of the affected nodes, refresh it —
        // the move changed its generalizations or specializations server-side.
        const viewedId = currentVisibleNode?.id;
        if (
          fetchNode &&
          setCurrentVisibleNode &&
          (viewedId === specializationId ||
            viewedId === generalizationId ||
            viewedId === toParent.nodeId)
        ) {
          const fresh = await fetchNode(viewedId, true);
          if (fresh) {
            setCurrentVisibleNode((cur: any) =>
              cur?.id === fresh.id ? fresh : cur,
            );
          }
        }
      } catch (error: any) {
        revert();
        setSnackbarMessage(
          `Failed to move "${nodes[specializationId]?.title ?? "node"}": ${
            (typeof error === "string" ? error : error?.message) ||
            "Please try again."
          }`,
        );
        recordLogs({
          type: "error",
          error: JSON.stringify({
            name: error?.name,
            message: typeof error === "string" ? error : error?.message,
            stack: error?.stack,
          }),
          at: "handleMove/move",
        });
      } finally {
        pendingWrites.end(specializationId, "generalizations");
      }
    } catch (error) {
      console.error(error);
    }
  };
  // const generateDomElementId = (node: NodeApi<PaginatedTreeData>): string => {
  //   const { id } = node.data;
  //   const isRootNode = node.level === 0;

  //   // Prefix root nodes to prevent browser hash auto-scrolling
  //   return isRootNode ? `tree-root-${id}` : id;
  // };

  // ── Rows and the tree's callbacks ──
  // Everything given to <Tree> keeps one identity: react-arborist rebuilds its
  // node tree and re-renders every row whenever one of its props changes.

  /** Opens a row the user asked to open: reads its children when needed,
   * fades them in, and scrolls them into view. */
  const openByUser = useStableCallback((node: Row) => {
    if (!node.isInternal) return;
    markEntering(node.data.id);
    ensureExpandedWithLazyLoad(node);
    requestReveal(node.data.id);
  });

  const toggleByUser = useStableCallback((node: Row) => {
    if (!node.isInternal) return;
    if (node.isOpen) node.close();
    else openByUser(node);
  });

  const loadMore = useStableCallback((treeId: string) => handleLoadMore(treeId));

  const prefetchTimerRef = useRef<number | undefined>(undefined);
  const cancelPrefetch = useCallback(
    () => window.clearTimeout(prefetchTimerRef.current),
    [],
  );
  /** Reads a closed row's children ahead once the pointer or the keyboard
   * focus has rested on it for PREFETCH_INTENT_MS. */
  const schedulePrefetch = useStableCallback((node: Row) => {
    const d = node.data;
    if (
      !onOutlineNodePrefetch ||
      node.isOpen ||
      !(d.outlineSpineOnly || d.outlineLoadChildren) ||
      inFlightRef.current.has(d.id)
    ) {
      return;
    }
    window.clearTimeout(prefetchTimerRef.current);
    prefetchTimerRef.current = window.setTimeout(
      () => onOutlineNodePrefetch(d),
      PREFETCH_INTENT_MS,
    );
  });

  useEffect(
    () => () => {
      window.clearTimeout(prefetchTimerRef.current);
      stopGlide();
    },
    [stopGlide],
  );

  const rowActions = useMemo<RowActions>(
    () => ({
      toggle: toggleByUser,
      loadMore,
      hoverStart: schedulePrefetch,
      hoverEnd: cancelPrefetch,
      isEntering,
    }),
    [toggleByUser, loadMore, schedulePrefetch, cancelPrefetch, isEntering],
  );

  const rowState = useMemo<RowState>(
    () => ({
      activeNodeId: currentVisibleNode?.id ?? null,
      pulse,
      loadingIds: loadingStates,
      nodesWithComments,
      specializationNumsUnder,
      showCopyButton,
      actions: rowActions,
    }),
    [
      currentVisibleNode?.id,
      pulse,
      loadingStates,
      nodesWithComments,
      specializationNumsUnder,
      showCopyButton,
      rowActions,
    ],
  );

  // A click selects the row and then activates it. onSelect is not used:
  // tree.select() from code (following the page to the node it shows) fires
  // it too, as if the row were clicked.
  const handleActivate = useStableCallback((node: Row) => {
    if (node.data.category) {
      toggleByUser(node);
      return;
    }
    if (node.data.isLoadMore) {
      return;
    }
    if (isProposalRow(node.data)) {
      // A skill is not stored: it is shown as a temporary node in this UI,
      // built from its proposal by the page.
      isTreeClickRef.current = true;
      treeActivatedNodeIdRef.current = node.data.nodeId;
      openNode(node.data.nodeId);
      return;
    }
    isTreeClickRef.current = true;
    treeActivatedNodeIdRef.current = node.data.nodeId;
    onOpenNodesTree(node.data.nodeId, node.data.name, node.data);
    // Selecting a node should also expand it (and lazy-load children if needed).
    if (!node.isOpen) {
      openByUser(node);
    }
  });

  const handleFocus = useStableCallback((node: Row) => schedulePrefetch(node));
  const handleTreeMove = useStableCallback(handleMove);
  const disableDrag = useCallback(
    (data: any) => !editEnabled || !!data?.oNetTask,
    [editEnabled],
  );
  const disableDrop = useCallback(
    ({ dragNodes }: any) =>
      !editEnabled || dragNodes?.some((n: any) => !!n.data?.oNetTask),
    [editEnabled],
  );

  /**
   * Keys react-arborist leaves out or does not load for: Enter opens the
   * focused node as a click does, and → or Space open a row whose children
   * are not read yet. The rest (↑ ↓ ← Home End PageUp PageDown, typing to
   * jump) are react-arborist's own. Marks the keyboard as in use, which shows
   * the focus ring.
   */
  const handleKeyDownCapture = useStableCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      yieldToUser();
      const tree = getTree();
      // A shortcut (a screenshot, a copy) is not moving through the rows.
      if (!tree || tree.isEditing || e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      containerRef.current?.setAttribute("data-keyboard", "");
      // A key pressed in a control inside a row (the copy button) is its own.
      const role = (e.target as HTMLElement).getAttribute?.("role");
      if (role !== "tree" && role !== "treeitem") return;
      const node = tree.focusedNode as Row | null;
      if (!node) return;
      const takeKey = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "Enter") {
        takeKey();
        if (node.data.isLoadMore) {
          loadMore(node.data.id);
        } else {
          node.select();
          node.activate();
        }
        return;
      }
      if (e.key === "ArrowRight" && node.isInternal && !node.isOpen) {
        takeKey();
        openByUser(node);
        return;
      }
      if (e.key === " " && node.isInternal) {
        takeKey();
        toggleByUser(node);
      }
    },
  );

  const handlePointerDownCapture = useCallback(() => {
    containerRef.current?.removeAttribute("data-keyboard");
    yieldToUser();
  }, [yieldToUser]);

  return (
    <Box className={styles.container}>
      {treeType !== "oNet" && userHasOntologyEditAccess(user, appName) && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            flexShrink: 0,
            px: "10px",
            py: "8px",
            backgroundColor: OUTLINE_SURFACE,
            borderBottom: "1px solid",
            borderColor: (theme) =>
              theme.palette.mode === "dark"
                ? "rgba(255,255,255,0.08)"
                : "rgba(15, 23, 42, 0.08)",
          }}
        >
          <ToggleButton
            value="edit"
            selected={editEnabled}
            onChange={() => setEditEnabled((prev: boolean) => !prev)}
            aria-label="Toggle edit mode"
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              borderRadius: "25px",
              px: 2.5,
              py: 0.2,
              fontWeight: 500,
              fontSize: "0.95rem",
              textTransform: "none",
              border: "1.5px solid orange",
              transition: "all 0.2s ease-in-out",
              bgcolor: (theme) =>
                theme.palette.mode === "dark" ? "#2b2b2b" : "#f8fafc",
              color: (theme) =>
                theme.palette.mode === "dark" ? "#f5f5f5" : "#1f2937",
              "&:hover": {
                bgcolor: (theme) =>
                  theme.palette.mode === "dark" ? "#3a3a3a" : "#eef2f7",
              },
              "&.Mui-selected": {
                bgcolor: "orange",
                color: "#fff",
                "&:hover": {
                  bgcolor: "#d17b00",
                },
              },
            }}
          >
            {editEnabled ? (
              <EditIcon fontSize="small" />
            ) : (
              <EditOffIcon fontSize="small" />
            )}
            Edit Outline: {editEnabled ? "On" : "Off"}
          </ToggleButton>
        </Box>
      )}
      <Box className={styles.split}>
        <Box
          ref={containerRef}
          className={styles.treeContainer}
          onKeyDownCapture={handleKeyDownCapture}
          onPointerDownCapture={handlePointerDownCapture}
          onWheel={yieldToUser}
          onTouchStart={yieldToUser}
          sx={{
            ...treeThemeVars,
            backgroundColor: OUTLINE_SURFACE,
            overflow: "hidden",
          }}
        >
          {/* Over the rows, so they don't shift as it comes and goes. */}
          <Fade
            in={showPendingBar}
            style={{
              transitionDelay: showPendingBar
                ? `${PENDING_BAR_DELAY_MS}ms`
                : "0ms",
            }}
            unmountOnExit
          >
            <LinearProgress
              aria-label="Finding the node in the outline"
              sx={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                zIndex: 2,
                height: 3,
                pointerEvents: "none",
                backgroundColor: "rgba(255, 165, 0, 0.18)",
                "& .MuiLinearProgress-bar": { backgroundColor: "orange" },
              }}
            />
          </Fade>
          <RowContext.Provider value={rowState}>
            <FillFlexParent>
              {(dimens) => (
                <Tree
                  {...dimens}
                  ref={attachTree}
                  data={treeData}
                  onMove={handleTreeMove}
                  selectionFollowsFocus={false}
                  disableMultiSelection
                  openByDefault={false}
                  searchTerm={searchTerm}
                  className={styles.tree}
                  rowClassName={styles.row}
                  rowHeight={30}
                  paddingTop={2}
                  indent={INDENT_STEP}
                  overscanCount={50}
                  onActivate={handleActivate}
                  onFocus={handleFocus}
                  disableDrag={disableDrag}
                  disableDrop={disableDrop}
                >
                  {OutlineRow}
                </Tree>
              )}
            </FillFlexParent>
          </RowContext.Provider>
        </Box>
      </Box>
    </Box>
  );
}

// The page re-renders often for reasons the outline does not show (the
// detail panel loading, a snackbar); the outline renders only when its own
// props change.
export default memo(OutlineView);

const IndentLines = ({ indent }: { indent: number }) => (
  <div className={styles.indentLines}>
    {Array.from(
      { length: Math.max(0, Math.round(indent / INDENT_STEP)) },
      (_, index) => (
        <div key={index} />
      ),
    )}
  </div>
);

/**
 * One row of the outline. It is defined here, outside OutlineView, so its
 * identity never changes: react-arborist renders it as a component, and a new
 * function on each render would unmount and remount every row. What changes
 * (the open node, loading rows, counts) comes through RowContext.
 */
function OutlineRow({
  node,
  style,
  dragHandle,
}: NodeRendererProps<PaginatedTreeData>) {
  const ctx = useContext(RowContext);
  const inputRef = useRef<HTMLInputElement>(null);
  // Decided once, when the row appears: a row that comes in with an
  // expansion fades in, and re-rendering it later never replays that.
  const [enteredAt] = useState<number | null>(() =>
    ctx?.actions.isEntering(node.parent?.id) ? performance.now() : null,
  );
  if (!ctx) return null;

  const { data } = node;
  const indent = Number.parseFloat(`${style.paddingLeft || 0}`);
  const isLoading = ctx.loadingIds.has(data.id);
  const entering =
    enteredAt !== null && performance.now() - enteredAt < ENTER_WINDOW_MS * 2;
  // Siblings come in one after another, a few milliseconds apart.
  const rowStyle = entering
    ? { ...style, animationDelay: `${Math.min(node.childIndex, 8) * 18}ms` }
    : style;

  if (data.isLoadingPlaceholder) {
    const width = data.id.endsWith("-1")
      ? "74%"
      : data.id.endsWith("-2")
        ? "58%"
        : "66%";
    return (
      <div
        style={rowStyle}
        id={data.id}
        className={clsx(styles.node, styles.skeletonRow, {
          [styles.rowEnter]: entering,
        })}
      >
        <IndentLines indent={indent} />
        <span className={styles.skeletonTrack}>
          <span className={styles.skeletonBar} style={{ width }} />
        </span>
      </div>
    );
  }

  if (data.isLoadMore) {
    return (
      <LoadMoreRow
        node={node}
        style={rowStyle}
        indent={indent}
        isLoading={isLoading}
        onLoadMore={ctx.actions.loadMore}
      />
    );
  }

  // A skill's row has its proposal's id, so it highlights when that
  // temporary node is the one open.
  const highlightable =
    !data.category || !!(data as any).highlightWhenActive;
  const isActiveNode = data.nodeId === ctx.activeNodeId && highlightable;
  const isPulsing =
    !!ctx.pulse &&
    data.nodeId === ctx.pulse.nodeId &&
    !isProposalRow(data) &&
    highlightable;
  const count = ctx.specializationNumsUnder[data.id];
  const onetCount = ctx.specializationNumsUnder[`${data.id}-extra`];
  const alternatives = data.actionAlternatives || [];

  return (
    <div
      // A new pulse restarts its animation.
      key={isPulsing ? `pulse-${ctx.pulse!.key}` : "row"}
      ref={dragHandle}
      style={rowStyle}
      id={data.id}
      className={clsx(styles.node, styles.treeNode, node.state, {
        [styles.activeNode]: isActiveNode,
        [styles.withCopyButton]: ctx.showCopyButton,
        [styles.pulse]: isPulsing,
        [styles.rowEnter]: entering,
      })}
      onPointerEnter={
        node.isInternal ? () => ctx.actions.hoverStart(node) : undefined
      }
      onPointerLeave={node.isInternal ? ctx.actions.hoverEnd : undefined}
    >
      <IndentLines indent={indent} />
      <div
        className={clsx(styles.arrowHitbox, {
          [styles.clickableArrow]: node.isInternal,
        })}
        onClick={(e) => {
          if (node.isInternal) {
            e.stopPropagation();
            ctx.actions.toggle(node);
          }
        }}
      >
        <FolderArrow node={node} isLoading={isLoading} />
      </div>
      <div className={styles.labelContainer}>
        <span
          className={clsx(styles.text, {
            [styles.categoryText]: data.category,
          })}
        >
          {node.isEditing ? (
            <Input node={node} inputRef={inputRef} />
          ) : (
            <span
              className={clsx(styles.nodeLabel, {
                [styles.mutedLabel]: data.task || data.comments,
                [styles.skillLabel]:
                  data.skillRow || !!data.name?.startsWith("(AI skill)"),
                [styles.categoryLabel]: data.category,
                [styles.onetLabel]: !data.category && !!data.oNetTask,
              })}
            >
              <span className={styles.nodeTitle}>
                {data.category ? <CollectionName name={data.name} /> : data.name}
              </span>
              {!data.category &&
                !isProposalRow(data) &&
                ctx.nodesWithComments.has(data.nodeId) && (
                  <Tooltip title="You have unread comments" arrow>
                    <ChatIcon className={styles.commentIcon} />
                  </Tooltip>
                )}
              {count > 0 && (
                <Tooltip
                  title={`Total number of ${data.name.toLowerCase() === "act" ? "activities" : "entities"} under this sub-ontology`}
                  arrow
                >
                  <span className={styles.countBadge}>{count}</span>
                </Tooltip>
              )}
              {onetCount > 0 && (
                <Tooltip
                  title="Total number of O*Net tasks under this sub-ontology"
                  arrow
                >
                  <span className={styles.countBadge}>{onetCount}</span>
                </Tooltip>
              )}
              {alternatives.length > 0 && (
                <>
                  <span className={styles.alternativesLabel}>
                    Alternatives:
                  </span>
                  <span className={styles.alternativesText}>
                    {alternatives.join(", ")}
                  </span>
                </>
              )}
              {ctx.showCopyButton && !isProposalRow(data) && (
                <CopyTitleButton
                  text={data.name}
                  className={COPY_BUTTON_CLASS}
                  sx={{ ml: 0.75, verticalAlign: "middle" }}
                />
              )}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

/** A collection's name, with its brackets fainter than the name. */
function CollectionName({ name }: { name: string }) {
  const inner = /^\[(.*)\]$/.exec(name)?.[1];
  if (inner === undefined) return <>{name}</>;
  return (
    <>
      <span className={styles.bracket}>[</span>
      {inner}
      <span className={styles.bracket}>]</span>
    </>
  );
}

function LoadMoreRow({
  node,
  style,
  indent,
  isLoading,
  onLoadMore,
}: {
  node: Row;
  style: React.CSSProperties;
  indent: number;
  isLoading: boolean;
  onLoadMore: (treeId: string) => void;
}) {
  return (
    <Tooltip
      title={node.data.name}
      arrow
      placement="top"
      slotProps={{
        popper: {
          sx: {
            "& .MuiTooltip-tooltip": {
              backgroundColor: (theme) =>
                theme.palette.mode === "dark" ? "#424242" : "#616161",
              color: "#fff",
              fontSize: "0.875rem",
              fontWeight: 500,
              borderRadius: "8px",
              padding: "8px 12px",
              boxShadow: "0 4px 14px rgba(0,0,0,0.15)",
            },
            "& .MuiTooltip-arrow": {
              color: (theme) =>
                theme.palette.mode === "dark" ? "#424242" : "#616161",
            },
          },
        },
      }}
    >
      <Box
        style={style}
        className={clsx(styles.node, styles.loadMoreNode)}
        id={node.data.id}
        onClick={() => !isLoading && onLoadMore(node.data.id)}
        sx={{
          cursor: isLoading ? "default" : "pointer",
          transition: "background-color 0.2s ease",
          borderRadius: "8px",
          minHeight: "24px",
          px: 0.75,
          userSelect: "none",
          borderLeft: "2px solid transparent",
          "&:hover": {
            backgroundColor: isLoading
              ? "transparent"
              : "rgba(255, 165, 0, 0.08)",
          },
          "&:active": {
            backgroundColor: isLoading
              ? "transparent"
              : "rgba(255, 165, 0, 0.12)",
          },
        }}
      >
        <IndentLines indent={indent} />
        <FolderArrow node={node} />
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            color: isLoading
              ? "rgba(255, 165, 0, 0.45)"
              : "rgba(255, 165, 0, 0.7)",
            fontSize: "16px",
            fontWeight: 700,
            transition: "all 0.2s ease-in-out",
            ".loadMoreNode:hover &": {
              color: isLoading ? "rgba(255, 165, 0, 0.45)" : "#ff9800",
            },
          }}
        >
          {isLoading ? (
            <Box
              sx={{
                width: "16px",
                height: "16px",
                border: "2px solid rgba(255, 165, 0, 0.3)",
                borderTop: "2px solid rgba(255, 165, 0, 0.8)",
                borderRadius: "50%",
                animation: "spin 1s linear infinite",
                "@keyframes spin": {
                  "0%": { transform: "rotate(0deg)" },
                  "100%": { transform: "rotate(360deg)" },
                },
              }}
            />
          ) : (
            "•••"
          )}
        </Box>
      </Box>
    </Tooltip>
  );
}

function Input({
  node,
  inputRef,
}: {
  node: NodeApi<PaginatedTreeData>;
  inputRef: React.RefObject<HTMLInputElement>;
}) {
  return (
    <input
      ref={inputRef}
      autoFocus
      name="name"
      type="text"
      defaultValue={node.data.name}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => node.reset()}
      onKeyDown={(e) => {
        if (e.key === "Escape") node.reset();
        if (e.key === "Enter") node.submit(e.currentTarget.value);
      }}
      style={{
        width: "100%",
      }}
    />
  );
}

/** The row's chevron. It turns, rather than being swapped, as the row opens:
 * at once on the click, before the children have loaded. */
function FolderArrow({
  node,
  isLoading = false,
}: {
  node: NodeApi<PaginatedTreeData>;
  isLoading?: boolean;
}) {
  const hasChildren = node.isInternal && (node.children || []).length > 0;
  const expandable =
    node.isInternal && (hasChildren || !!node.data.hasUnresolvedChildren);

  return (
    <span className={styles.arrow}>
      {expandable ? (
        <KeyboardArrowRightIcon
          fontSize="inherit"
          className={clsx(styles.chevron, {
            [styles.chevronOpen]: node.isOpen && (hasChildren || isLoading),
          })}
        />
      ) : null}
    </span>
  );
}
