import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Tree } from "react-arborist";
import styles from "./drag.tree.module.css";
import {
  Box,
  Fade,
  LinearProgress,
  Theme,
  ToggleButton,
  useTheme,
} from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import EditOffIcon from "@mui/icons-material/EditOff";
import { buildOneLevelFromSpecializations } from "@components/lib/utils/loadOutlineFromPathIds";
import { userHasOntologyEditAccess } from "@components/lib/utils/helpers";
import { TreeData } from "@components/types/INode";
import { useAuth } from "../context/AuthContext";
import { FillFlexParent } from "./fill-flex-parent";
import { openNode, useReviewMode } from "../Review/ReviewModeContext";
import { OpenSkill, placeOpenSkill } from "@components/lib/outline/openSkill";
import {
  ENTER_WINDOW_MS,
  INDENT_STEP,
  PENDING_BAR_DELAY_MS,
  PREFETCH_INTENT_MS,
  SKELETON_DELAY_MS,
} from "./outline/constants";
import { OutlineRow, RowContext } from "./outline/OutlineRow";
import {
  dedupeSkillRows,
  isProposalRow,
  loadingCountFor,
  loadingPlaceholderRows,
  toOutlineRows,
  useStableCallback,
} from "./outline/rows";
import type {
  OutlineRowData,
  OutlineTree,
  OutlineViewProps,
  Row,
  RowActions,
  RowState,
} from "./outline/types";
import {
  buildNodePathIndex,
  useFollowOpenNode,
} from "./outline/useFollowOpenNode";
import { useOutlineMove } from "./outline/useOutlineMove";
import { useOutlineScroll } from "./outline/useOutlineScroll";
import { useSharedOpenState } from "./outline/useSharedOpenState";

export type { OutlineViewProps } from "./outline/types";

const EMPTY_SET = new Set<string>();

/** The ground the outline and its toolbar share. */
const OUTLINE_SURFACE = (theme: Theme) =>
  theme.palette.mode === "dark" ? "#2f3136" : "#eef2f7";

/**
 * The outline: the page's tree of nodes, drawn by react-arborist. It opens
 * rows lazily, reading their children when they open (or ahead, on hover),
 * follows the node the page shows (outline/useFollowOpenNode), glides to rows
 * (outline/useOutlineScroll), shares its open rows with the graph
 * (outline/useSharedOpenState) and, while edited, moves rows
 * (outline/useOutlineMove).
 */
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
  onOutlineNodeOpen,
  onOutlineNodePrefetch,
  onOutlineNodeRefresh,
  nodesWithComments = EMPTY_SET,
  searchTerm = "",
  selectAlign = "auto",
  showCopyButton = false,
  expandAncestorCategories = true,
  pulse = null,
  pendingNodeId = null,
  expandedNodes,
  setExpandedNodes,
}: OutlineViewProps) {
  const [{ user }] = useAuth();
  const theme = useTheme();
  const reviewMode = useReviewMode();
  const [treeData, setTreeData] = useState<OutlineRowData[]>([]);
  const [editEnabled, setEditEnabled] = useState(false);
  const [loadingStates, setLoadingStates] = useState<Set<string>>(new Set());
  // Rows whose children are being read, kept in step with the reads
  // themselves: loadingStates reaches the rows a render later.
  const inFlightRef = useRef(new Set<string>());
  const containerRef = useRef<HTMLDivElement>(null);
  const isDarkMode = theme.palette.mode === "dark";
  const getTree = () => treeRef.current as OutlineTree | null | undefined;

  const treeThemeVars = useMemo(
    () => ({
      "--tree-surface": isDarkMode ? "#2f3136" : "#eef2f7",
      "--tree-active-bg": isDarkMode
        ? "rgba(76, 175, 80, 0.16)"
        : "rgba(76, 175, 80, 0.12)",
      "--tree-active-hover-bg": isDarkMode
        ? "rgba(76, 175, 80, 0.2)"
        : "rgba(76, 175, 80, 0.16)",
      // The bar on the open row's left edge.
      "--tree-active-bar": isDarkMode ? "#66bb6a" : "#43a047",
      "--tree-hover-bg": isDarkMode
        ? "rgba(255,255,255,0.05)"
        : "rgba(0,0,0,0.04)",
      "--tree-primary-text": theme.palette.text.primary,
      "--tree-secondary-text": theme.palette.text.secondary,
      "--tree-category-text": isDarkMode ? "#e2a350" : "#b45f06",
      "--tree-leaf-dot": isDarkMode
        ? "rgba(255, 255, 255, 0.28)"
        : "rgba(15, 23, 42, 0.25)",
      "--tree-scrollbar": isDarkMode
        ? "rgba(255, 255, 255, 0.22)"
        : "rgba(15, 23, 42, 0.22)",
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
        (c) => !isProposalRow(c),
      ).length === 0
    ) {
      const parent = nodes[node.data.nodeId];
      let optimisticChildren: TreeData[] = [];
      if (parent?.specializations?.length) {
        const childById: Record<string, any> = { ...nodes };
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
      .then((shown) => shown !== false)
      .catch((err) => {
        console.error(err);
        return false;
      })
      .then((shown) => {
        inFlightRef.current.delete(treeId);
        // The rows that replace the placeholders fade in too.
        markEntering(treeId);
        setLoadingStates((s) => {
          const n = new Set(s);
          n.delete(treeId);
          return n;
        });
        // Nothing to show after all: the row closes, as the graph's node
        // stays closed, rather than standing open and empty.
        if (!shown) getTree()?.close(treeId);
      });
  });

  // The skill whose proposal is open, if any, shown as a temporary row under
  // the parent its proposal places it under (lib/outline/openSkill). That is
  // the temporary node's primaryParentId, the parent the page loads the path
  // through. Not shown while the outline is edited, so drag-and-drop only
  // counts real nodes.
  const openSkillNode = currentVisibleNode;
  const openSkillId: string | null =
    openSkillNode?._skillProposal && openSkillNode.primaryParentId
      ? openSkillNode.id
      : null;
  const openSkillTitle: string = openSkillId ? openSkillNode?.title || "" : "";
  const openSkillParentId: string | null = openSkillId
    ? openSkillNode?.primaryParentId ?? null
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
  useEffect(() => {
    // Use tree data from current node's nodeTreeData field
    setTreeData(
      dedupeSkillRows(
        placeOpenSkill(toOutlineRows(treeViewData), openSkill),
        openSkill?.id,
      ),
    );
  }, [treeViewData, openSkill]);

  const nodePathIndex = useMemo(() => buildNodePathIndex(treeData), [treeData]);

  // The open node's path reloads on every navigation, but when its row is
  // here already (a click in the outline) there is nothing to wait for.
  const showPendingBar =
    !!pendingNodeId &&
    !(
      pendingNodeId === currentVisibleNode?.id &&
      nodePathIndex.has(pendingNodeId)
    );

  const { yieldToUser, scrollRowIntoView, selectRow, requestReveal } =
    useOutlineScroll(treeRef, treeData);

  const lastPulseKeyRef = useRef<number | null>(null);
  useEffect(() => {
    if (!pulse || lastPulseKeyRef.current === pulse.key) return;
    lastPulseKeyRef.current = pulse.key;
    const path = nodePathIndex.get(pulse.nodeId)?.[0];
    if (path) scrollRowIntoView(path[path.length - 1], "center");
  }, [pulse, nodePathIndex, scrollRowIntoView]);

  const { attachTree, treeMounts, markOpenedFromOutline } = useFollowOpenNode({
    treeRef,
    treeData,
    nodePathIndex,
    openNodeId: currentVisibleNode?.id ?? null,
    reviewMode,
    selectAlign,
    expandAncestorCategories,
    selectRow,
    ensureExpandedWithLazyLoad,
  });

  const { initialOpenState, onToggle: handleToggle } = useSharedOpenState({
    treeRef,
    treeData,
    treeViewData,
    treeMounts,
    expandedNodes,
    setExpandedNodes,
    openLazyRow: ensureExpandedWithLazyLoad,
  });

  const handleMove = useOutlineMove({
    editEnabled,
    user,
    nodes,
    treeData,
    setTreeData,
    onInstantTreeUpdate,
    currentVisibleNode,
    setCurrentVisibleNode,
    setSnackbarMessage,
    fetchNode,
    appName,
  });

  // ── Rows and the tree's callbacks ──
  // Everything given to <Tree> keeps one identity: react-arborist rebuilds its
  // node tree and re-renders every row whenever one of its props changes.
  // (initialOpenState is read once, when the tree is made.)

  /** Opens a row the user asked to open: reads its children when needed,
   * fades them in, and scrolls them into view. */
  const openByUser = useStableCallback((node: Row) => {
    if (!node.isInternal) return;
    const d = node.data;
    const loaded = !d.outlineSpineOnly && !d.outlineLoadChildren;
    markEntering(d.id);
    ensureExpandedWithLazyLoad(node);
    requestReveal(d.id);
    // Children already here may be old: the page reads them again if so.
    if (loaded && !d.category && !isProposalRow(d)) onOutlineNodeRefresh?.(d);
  });

  const toggleByUser = useStableCallback((node: Row) => {
    if (!node.isInternal) return;
    if (node.isOpen) node.close();
    else openByUser(node);
  });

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

  useEffect(() => () => window.clearTimeout(prefetchTimerRef.current), []);

  const rowActions = useMemo<RowActions>(
    () => ({
      toggle: toggleByUser,
      hoverStart: schedulePrefetch,
      hoverEnd: cancelPrefetch,
      isEntering,
    }),
    [toggleByUser, schedulePrefetch, cancelPrefetch, isEntering],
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
    if (isProposalRow(node.data)) {
      // A skill is not stored: it is shown as a temporary node in this UI,
      // built from its proposal by the page.
      markOpenedFromOutline(node.data.nodeId);
      openNode(node.data.nodeId);
      return;
    }
    markOpenedFromOutline(node.data.nodeId);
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
        node.select();
        node.activate();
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
                  initialOpenState={initialOpenState}
                  onToggle={handleToggle}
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
