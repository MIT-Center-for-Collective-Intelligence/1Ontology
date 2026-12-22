import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
  type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  Box,
  CircularProgress,
  IconButton,
  Tooltip,
  useTheme,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import FitScreenRoundedIcon from "@mui/icons-material/FitScreenRounded";
import MyLocationRoundedIcon from "@mui/icons-material/MyLocationRounded";
import { TreeData } from "@components/types/INode";
import {
  ONET_ACTIVE_FILL,
  ONET_COLOR,
  ONET_TEXT_COLOR,
} from "@components/lib/CONSTANTS";
import {
  CHILD_PAGE,
  GRAPH_FONT,
  ancestorKeys,
  layoutTreeGraph,
  openPathKeys,
  subtreeKeys,
  type TreeGraphEdge,
  type TreeGraphNode,
} from "./treeGraphLayout";
import styles from "./GraphView.module.css";
import { handleAt } from "@components/lib/utils/flowHandles";

type GraphViewProps = {
  treeData: TreeData[];
  setExpandedNodes: (
    state: Set<string> | ((previous: Set<string>) => Set<string>),
  ) => void;
  /** Reads a lazy row's children into the tree; true when it may open. */
  onLoadNodeChildren?: (row: TreeGraphNode) => Promise<boolean>;
  /** A node opened whose children are loaded: the page may read them again,
   * if they were read a while ago, so that others' changes show. */
  onRefreshNodeChildren?: (row: TreeGraphNode) => void;
  expandedNodes: Set<string>;
  onOpenNodeDagre: (ontologyId: string, nodeTitle?: string) => void;
  currentVisibleNode: {
    id?: string;
    specializations?: { nodes?: { id: string }[] }[];
  } | null;
  /** When set, labels wrap onto new lines after about this many characters. */
  maxLabelChars?: number;
  /** Height of the graph; fills the parent by default. */
  height?: number | string;
  /** When set, the initial fit-to-screen zoom never goes above this scale. */
  maxFitScale?: number;
  /** When set, nodes marked `oNetTask` get this border and text color. */
  oNetTaskColor?: string;
  /** The viewport, and how many children each node shows, are kept under
   * this key while the graph is not shown. */
  viewKey?: string;
  /** Measures a label; defaults to the browser's text measurement. */
  measureText?: (text: string) => number;
};

type NodeColors = { fill: string; stroke: string; text: string };
type GraphPalette = {
  surface: string;
  node: NodeColors;
  category: NodeColors;
  active: NodeColors;
  onet: NodeColors;
  onetActive: NodeColors;
  more: NodeColors;
  edge: string;
  pathEdge: string;
  countFill: string;
  countText: string;
  controlFill: string;
  controlBorder: string;
};

/** The graph's colors follow the outline's: orange collections and O*NET
 * tasks, and the open node green with a light border. */
const PALETTES: { dark: GraphPalette; light: GraphPalette } = {
  dark: {
    surface: "#2f3136",
    node: {
      fill: "#3d4048",
      stroke: "rgba(255, 255, 255, 0.14)",
      text: "#eef0f4",
    },
    category: {
      fill: "#3b342a",
      stroke: "rgba(245, 167, 66, 0.5)",
      text: "#f5a742",
    },
    active: {
      fill: "#2f5b3a",
      stroke: "rgba(255, 255, 255, 0.8)",
      text: "#ffffff",
    },
    onet: { fill: "#3d4048", stroke: ONET_COLOR, text: "#ff9a57" },
    onetActive: { fill: "#54331c", stroke: ONET_COLOR, text: "#ffd2b0" },
    more: {
      fill: "transparent",
      stroke: "rgba(255, 255, 255, 0.3)",
      text: "#a9b4c3",
    },
    edge: "rgba(160, 174, 192, 0.45)",
    pathEdge: "#f5a742",
    countFill: "#565b66",
    countText: "#ffffff",
    controlFill: "#3d4048",
    controlBorder: "rgba(255, 255, 255, 0.14)",
  },
  light: {
    surface: "#eef2f7",
    node: { fill: "#ffffff", stroke: "#c5cfdb", text: "#1f2937" },
    category: { fill: "#fff4e0", stroke: "#eab061", text: "#9a5206" },
    active: { fill: "#d3eed7", stroke: "#4caf50", text: "#14361b" },
    onet: { fill: "#ffffff", stroke: ONET_COLOR, text: ONET_TEXT_COLOR },
    onetActive: {
      fill: ONET_ACTIVE_FILL,
      stroke: ONET_COLOR,
      text: ONET_TEXT_COLOR,
    },
    more: { fill: "transparent", stroke: "#9aa8b8", text: "#475569" },
    edge: "#aab6c5",
    pathEdge: "#e9821c",
    countFill: "#64748b",
    countText: "#ffffff",
    controlFill: "#ffffff",
    controlBorder: "#c5cfdb",
  },
};

const SCALE_EXTENT: [number, number] = [0.1, 2.5];
const ZOOM_STEP = 1.3;
const OPEN_SCALE = 0.9;
/** Where the open node goes across the panel: right of the middle, so the node
 * it comes from is in view too. */
const CENTER_X = 0.58;
const FIT_PADDING = "28px";
const FIT_MARGIN = 28;
const MOVE_MS = 350;
const PRO_OPTIONS = { hideAttribution: true };
const FLOW_STYLE = { background: "transparent" };

/** What the graph keeps while it is unmounted, such as between the outline
 * and graph tabs. */
type KeptView = {
  /** The viewport, and the open node it was left on. */
  viewport?: { value: Viewport; selectedId: string | null };
  /** How many children each open node shows, by its key. */
  shownChildren: ReadonlyMap<string, number>;
  /** The open node the graph last showed and expanded. */
  handledId: string | null;
};
const KEPT_VIEWS = new Map<string, KeptView>();
const keptViewFor = (viewKey: string | undefined): KeptView => {
  const fresh: KeptView = { shownChildren: new Map(), handledId: null };
  if (!viewKey) return fresh;
  const kept = KEPT_VIEWS.get(viewKey);
  if (kept) return kept;
  KEPT_VIEWS.set(viewKey, fresh);
  return fresh;
};

// Label widths, by label. The layout measures every visible label each time
// it runs, and labels repeat from one layout to the next.
const measureCache = new Map<string, number>();
let measureContext: CanvasRenderingContext2D | null = null;
const measureCanvasText = (text: string) => {
  const cached = measureCache.get(text);
  if (cached !== undefined) return cached;
  if (typeof document === "undefined") return text.length * 8;
  if (!measureContext) {
    measureContext = document.createElement("canvas").getContext("2d");
    if (measureContext) measureContext.font = GRAPH_FONT;
  }
  const width = measureContext
    ? measureContext.measureText(text).width
    : text.length * 8;
  measureCache.set(text, width);
  return width;
};

/** Changes when web fonts finish loading. Widths measured before then are in
 * a fallback font, so they are dropped and the graph is laid out again. */
const useFontsVersion = () => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (!fonts) return;
    let live = true;
    const remeasure = () => {
      if (!live) return;
      measureCache.clear();
      measureContext = null;
      setVersion((previous) => previous + 1);
    };
    if (fonts.status !== "loaded") void fonts.ready.then(remeasure);
    fonts.addEventListener?.("loadingdone", remeasure);
    return () => {
      live = false;
      fonts.removeEventListener?.("loadingdone", remeasure);
    };
  }, []);
  return version;
};

type Badge = "count" | "collapse" | null;

type GraphNodeData = {
  key: string;
  title: string;
  lines: string[];
  width: number;
  height: number;
  fill: string;
  stroke: string;
  text: string;
  labelWeight: number;
  isCategory: boolean;
  isONet: boolean;
  isActive: boolean;
  isExpanded: boolean;
  hasChildren: boolean;
  childCount: number;
  /** For a "more" node, the node whose children it shows more of. */
  moreOf: string | null;
  badge: Badge;
  badgeFill: string;
  badgeText: string;
  ariaLabel: string;
  badgeTitle: string;
  isLoading: boolean;
};

type GraphNodeType = Node<GraphNodeData, "graph">;

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

const kindOf = (node: TreeGraphNode) =>
  node.isCategory ? "collection" : node.isONet ? "O*NET task" : "node";

const buildAriaLabel = (node: TreeGraphNode, active: boolean) => {
  if (node.isMore) {
    const next = Math.min(CHILD_PAGE, node.hiddenCount);
    return `Show ${next} more of ${plural(node.hiddenCount, "hidden specialization")}`;
  }
  const kind = kindOf(node);
  const state = active ? ", open" : "";
  if (!node.hasChildren) return `${kind}: ${node.title}${state}`;
  const children = plural(node.childCount, "specialization");
  return `${kind}: ${node.title}${state}, ${node.isExpanded ? "expanded" : "collapsed"}, ${children}`;
};

const badgeTitleFor = (node: TreeGraphNode, badge: Badge) => {
  const place = node.isCategory ? "collection" : "node";
  if (badge === "collapse")
    return `Hide the ${plural(node.childCount, "specialization")} under ${node.title}.`;
  return node.childCount === 1
    ? `This ${place} has a specialization under it. Click to expand.`
    : `This ${place} has ${node.childCount} specializations under it. Click to expand.`;
};

const ActionsContext = React.createContext<{
  activate: (key: string, isCategory: boolean, title: string) => void;
  toggle: (key: string) => void;
  showMore: (parentKey: string) => void;
}>({ activate: () => {}, toggle: () => {}, showMore: () => {} });

const GraphNodeView = memo(({ data }: NodeProps<GraphNodeType>) => {
  const { activate, toggle, showMore } = React.useContext(ActionsContext);
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (data.moreOf) showMore(data.moreOf);
    else void activate(data.key, data.isCategory, data.title);
  };
  const label = (
    <span
      className={styles.label}
      style={{ fontWeight: data.labelWeight, color: data.text }}
    >
      {data.lines.join("\n")}
    </span>
  );
  const target = (
    <Handle
      id="target"
      type="target"
      position={Position.Left}
      className={styles.handle}
      isConnectable={false}
    />
  );
  if (data.moreOf) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={data.ariaLabel}
        title={data.ariaLabel}
        className={`nodrag nopan ${styles.node} ${styles.more}`}
        style={{
          width: data.width,
          height: data.height,
          background: data.fill,
          border: `1px dashed ${data.stroke}`,
          color: data.text,
        }}
        onKeyDown={onKeyDown}
      >
        {target}
        {label}
      </div>
    );
  }
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={data.ariaLabel}
      aria-expanded={data.hasChildren ? data.isExpanded : undefined}
      className={`nodrag nopan ${styles.node}`}
      style={{
        width: data.width,
        height: data.height,
        background: data.fill,
        border: `${borderWidthOf(data.isActive)}px solid ${data.stroke}`,
        color: data.text,
      }}
      onKeyDown={onKeyDown}
    >
      {target}
      {label}
      {data.badge && (
        <button
          type="button"
          className={`nodrag nopan ${styles.badge}`}
          style={{ background: data.badgeFill, color: data.badgeText }}
          title={data.isLoading ? "Loading children…" : data.badgeTitle}
          aria-label={data.isLoading ? "Loading children" : data.badgeTitle}
          aria-busy={data.isLoading || undefined}
          disabled={data.isLoading}
          onClick={(event) => {
            event.stopPropagation();
            void toggle(data.key);
          }}
        >
          {data.isLoading ? (
            <CircularProgress
              size={12}
              thickness={5}
              aria-hidden
              sx={{ color: data.badgeText }}
            />
          ) : data.badge === "collapse" ? (
            <RemoveRoundedIcon aria-hidden className={styles.badgeIcon} />
          ) : (
            data.childCount
          )}
        </button>
      )}
      <Handle
        id="source"
        type="source"
        position={Position.Right}
        className={styles.handle}
        isConnectable={false}
      />
    </div>
  );
});
GraphNodeView.displayName = "GraphNodeView";

const nodeTypes = { graph: GraphNodeView };

/** A box's border, which GraphNodeView draws: the open node's is thicker. */
const borderWidthOf = (active: boolean) => (active ? 1.75 : 1);

const GraphViewCanvas = ({
  treeData,
  setExpandedNodes,
  expandedNodes,
  onOpenNodeDagre,
  currentVisibleNode,
  maxLabelChars,
  height = "100%",
  maxFitScale,
  oNetTaskColor,
  viewKey,
  measureText = measureCanvasText,
  onLoadNodeChildren,
  onRefreshNodeChildren,
}: GraphViewProps) => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const palette = PALETTES[dark ? "dark" : "light"];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [instance, setInstance] = useState<ReactFlowInstance<
    GraphNodeType,
    Edge
  > | null>(null);
  const { zoomTo, fitView, setViewport, getZoom } = useReactFlow();
  const selectedId = currentVisibleNode?.id ?? null;
  // For code that runs after a read: the node open by then.
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(new Set());
  const kept = useMemo(() => keptViewFor(viewKey), [viewKey]);
  // How many children each node shows lives in `kept`, so it outlasts the
  // graph; this state only redraws the graph when it changes.
  const [, setShownVersion] = useState(0);
  const shownChildren = kept.shownChildren;
  const fontsVersion = useFontsVersion();

  // The path tree reads the open node's children only when the outline opens
  // them. Until then its row has none, so its count comes from the full node.
  const childCountFor = useCallback(
    (row: TreeData): number | undefined => {
      if (row.category || !currentVisibleNode) return undefined;
      if ((row.nodeId || row.id) !== currentVisibleNode.id) return undefined;
      const specializations = currentVisibleNode.specializations;
      if (!Array.isArray(specializations)) return undefined;
      return specializations.reduce(
        (total, collection) => total + (collection.nodes?.length ?? 0),
        0,
      );
    },
    [currentVisibleNode],
  );
  // The path to the open node is shown even past its parents' limits.
  const pinnedKeys = useMemo(() => {
    const keys = new Set(ancestorKeys(treeData, selectedId));
    if (selectedId) keys.add(selectedId);
    return keys;
  }, [treeData, selectedId]);
  const layout = useMemo(
    () =>
      layoutTreeGraph({
        treeData,
        expandedNodes,
        maxLabelChars,
        measureText,
        childCountFor,
        shownChildren,
        pinnedKeys,
      }),
    // fontsVersion: lay out again, with widths measured in the loaded font.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      treeData,
      expandedNodes,
      maxLabelChars,
      measureText,
      childCountFor,
      shownChildren,
      pinnedKeys,
      fontsVersion,
    ],
  );
  const openPath = useMemo(
    () => openPathKeys(layout.nodes, selectedId),
    [layout.nodes, selectedId],
  );
  const byKey = useMemo(
    () => new Map(layout.nodes.map((node) => [node.key, node])),
    [layout.nodes],
  );

  /** The panel's size; before it is measured, a guess from the window. */
  const viewSize = useCallback(() => {
    const element = containerRef.current;
    const hasWindow = typeof window !== "undefined";
    return {
      width:
        element?.clientWidth || (hasWindow ? (window.innerWidth * 70) / 100 : 800),
      height: element?.clientHeight || (hasWindow ? window.innerHeight : 600),
    };
  }, []);

  // A node being read shows a spinner in its pill and ignores clicks until
  // the read is done, so the same read is not started twice.
  const loadingKeysRef = useRef(new Set<string>());
  // The camera makes one move for each change. A node the user, or the page,
  // opens has its children brought into view once they are in the layout;
  // otherwise a newly opened node is centred.
  const revealKeyRef = useRef<string | null>(null);
  const lastCenteredIdRef = useRef<string | null>(null);

  /** Shows a node's children, reading them first when the row has not got
   * them. True when it is open. `reveal` brings them into view. */
  const expandNode = useCallback(
    async (key: string, reveal: boolean) => {
      const row = byKey.get(key);
      if (!row || (!row.hasChildren && !row.needsLoad)) return false;
      if (row.needsLoad) {
        if (!onLoadNodeChildren) return false;
        if (reveal) revealKeyRef.current = key;
        if (loadingKeysRef.current.has(key)) return false;
        loadingKeysRef.current.add(key);
        setLoadingKeys((previous) => new Set(previous).add(key));
        let loaded = false;
        try {
          loaded = await onLoadNodeChildren(row);
        } catch {
          loaded = false;
        }
        loadingKeysRef.current.delete(key);
        setLoadingKeys((previous) => {
          const next = new Set(previous);
          next.delete(key);
          return next;
        });
        if (!loaded) {
          // Without its children there is nothing to show: it stays closed
          // with its count, and the camera treats it as any other node.
          if (revealKeyRef.current === key) {
            revealKeyRef.current = null;
            if (selectedIdRef.current === key) lastCenteredIdRef.current = null;
          }
          return false;
        }
      } else if (reveal) {
        revealKeyRef.current = key;
        // Its children are here already, but may be old.
        if (!row.isCategory) onRefreshNodeChildren?.(row);
      }
      setExpandedNodes((previous) =>
        previous.has(key) ? previous : new Set(previous).add(key),
      );
      return true;
    },
    [byKey, onLoadNodeChildren, onRefreshNodeChildren, setExpandedNodes],
  );
  const collapseNode = useCallback(
    (key: string) =>
      setExpandedNodes((previous) => {
        if (!previous.has(key)) return previous;
        const next = new Set(previous);
        next.delete(key);
        return next;
      }),
    [setExpandedNodes],
  );
  /** The pill: shows or hides a node's children, without opening it. */
  const toggle = useCallback(
    async (key: string) => {
      if (expandedNodes.has(key)) collapseNode(key);
      else await expandNode(key, true);
    },
    [collapseNode, expandNode, expandedNodes],
  );
  /** A click on a node, or Enter: opens it and shows its children. It never
   * hides them; the pill does. A collection has nothing to open, so it
   * toggles, as in the outline. */
  const activate = useCallback(
    async (key: string, isCategory: boolean, title: string) => {
      if (isCategory) {
        await toggle(key);
        return;
      }
      onOpenNodeDagre(key, title);
      if (!expandedNodes.has(key)) await expandNode(key, true);
    },
    [expandNode, expandedNodes, onOpenNodeDagre, toggle],
  );
  /** A "more" node: shows the next CHILD_PAGE children of its parent. They
   * appear where the "more" node was, so the camera stays. */
  const showMore = useCallback(
    (parentKey: string) => {
      const next = new Map(kept.shownChildren);
      next.set(parentKey, (next.get(parentKey) ?? CHILD_PAGE) + CHILD_PAGE);
      kept.shownChildren = next;
      setShownVersion((version) => version + 1);
    },
    [kept],
  );
  const actions = useMemo(
    () => ({ activate, toggle, showMore }),
    [activate, toggle, showMore],
  );

  // The node the outline, the search or a click has opened: show it, and its
  // children. Once for each node opened (kept while the graph is hidden), so
  // a node the user closes afterwards stays closed.
  const handledIdRef = useRef(kept.handledId);
  const ancestorsOpenedForRef = useRef<string | null>(null);
  useEffect(() => {
    handledIdRef.current = kept.handledId;
    ancestorsOpenedForRef.current = null;
  }, [kept]);
  useEffect(() => {
    if (!selectedId || selectedId === handledIdRef.current) return;
    const selected = byKey.get(selectedId);
    if (!selected) {
      // Not in the graph yet: a node on the path to it is closed. Open the
      // path, once, and wait for a layout that shows it.
      if (ancestorsOpenedForRef.current === selectedId) return;
      const path = ancestorKeys(treeData, selectedId);
      if (path.length === 0) return;
      ancestorsOpenedForRef.current = selectedId;
      setExpandedNodes((previous) =>
        path.every((key) => previous.has(key))
          ? previous
          : new Set([...previous, ...path]),
      );
      return;
    }
    handledIdRef.current = selectedId;
    kept.handledId = selectedId;
    if (expandedNodes.has(selectedId) || selected.isCategory) return;
    void expandNode(selectedId, true);
  }, [
    byKey,
    expandNode,
    expandedNodes,
    kept,
    selectedId,
    setExpandedNodes,
    treeData,
  ]);

  // A row can be marked open while its children are not loaded (opened in
  // the outline before a reload, say): read them to show them, without
  // moving the camera. If they cannot be read, it closes, with its count.
  useEffect(() => {
    if (!onLoadNodeChildren) return;
    const pending = layout.nodes.find(
      (node) =>
        node.isExpanded &&
        node.needsLoad &&
        !loadingKeysRef.current.has(node.key),
    );
    if (!pending) return;
    void expandNode(pending.key, false).then((open) => {
      if (!open) collapseNode(pending.key);
    });
  }, [collapseNode, expandNode, layout.nodes, onLoadNodeChildren]);

  const nodeColors = useCallback(
    (node: TreeGraphNode, active: boolean): NodeColors => {
      if (node.isMore) return palette.more;
      const isONet = !!oNetTaskColor && !node.isCategory && node.isONet;
      if (isONet) {
        const colors = active ? palette.onetActive : palette.onet;
        return { ...colors, stroke: oNetTaskColor };
      }
      if (active) return palette.active;
      return node.isCategory ? palette.category : palette.node;
    },
    [oNetTaskColor, palette],
  );

  const nodes: GraphNodeType[] = useMemo(
    () =>
      layout.nodes.map((node) => {
        const active =
          !node.isCategory && !node.isMore && node.key === selectedId;
        const colors = nodeColors(node, active);
        const isONet = !!oNetTaskColor && !node.isCategory && node.isONet;
        const badge: Badge =
          node.isMore || !node.hasChildren
            ? null
            : node.isExpanded
              ? "collapse"
              : "count";
        // Its size and handles, so React Flow draws its edges without
        // measuring it (lib/utils/flowHandles): an edge to a node off
        // screen, which onlyRenderVisibleElements never renders, and every
        // edge after an update, which gives React Flow new node objects. The
        // handles sit inside the border, as GraphNodeView's are.
        const inset = borderWidthOf(active);
        const handles = [
          handleAt(
            node.width,
            node.height,
            Position.Left,
            "target",
            "target",
            inset,
          ),
          ...(node.isMore
            ? []
            : [
                handleAt(
                  node.width,
                  node.height,
                  Position.Right,
                  "source",
                  "source",
                  inset,
                ),
              ]),
        ];
        return {
          id: node.key,
          type: "graph" as const,
          position: { x: node.x, y: node.y },
          width: node.width,
          height: node.height,
          measured: { width: node.width, height: node.height },
          handles,
          draggable: false,
          selectable: false,
          connectable: false,
          focusable: false,
          data: {
            key: node.key,
            title: node.title,
            lines: node.lines,
            width: node.width,
            height: node.height,
            fill: colors.fill,
            stroke: colors.stroke,
            text: colors.text,
            labelWeight: node.isCategory || active ? 600 : 400,
            isCategory: node.isCategory,
            isONet,
            isActive: active,
            isExpanded: node.isExpanded,
            hasChildren: node.hasChildren,
            childCount: node.childCount,
            moreOf: node.isMore ? node.parentKey : null,
            badge,
            badgeFill: palette.countFill,
            badgeText: palette.countText,
            ariaLabel: buildAriaLabel(node, active),
            badgeTitle: badge ? badgeTitleFor(node, badge) : "",
            isLoading: loadingKeys.has(node.key),
          },
        };
      }),
    [layout.nodes, loadingKeys, nodeColors, oNetTaskColor, palette, selectedId],
  );

  const edges: Edge[] = useMemo(
    () =>
      layout.edges.map((edge: TreeGraphEdge) => {
        const onPath = openPath.has(edge.source) && openPath.has(edge.target);
        return {
          id: edge.id,
          source: edge.source,
          target: edge.target,
          sourceHandle: "source",
          targetHandle: "target",
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          style: {
            stroke: onPath ? palette.pathEdge : palette.edge,
            strokeWidth: onPath ? 2 : 1.25,
          },
          focusable: false,
          selectable: false,
        };
      }),
    [layout.edges, openPath, palette],
  );

  const handleNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      const item = byKey.get(node.id);
      const data = node.data as GraphNodeData;
      const moreOf = item ? (item.isMore ? item.parentKey : null) : data.moreOf;
      if (moreOf) {
        showMore(moreOf);
        return;
      }
      void activate(
        node.id,
        item?.isCategory ?? data.isCategory,
        item?.title ?? data.title,
      );
    },
    [activate, byKey, showMore],
  );

  const fit = useCallback(
    (duration: number) =>
      fitView({
        padding: FIT_PADDING,
        minZoom: SCALE_EXTENT[0],
        maxZoom: maxFitScale ?? SCALE_EXTENT[1],
        duration,
      }),
    [fitView, maxFitScale],
  );

  /** Brings a node to its place in the view, at `zoom` or at the current zoom
   * if that is closer in. False when the node is not shown. */
  const centerOn = useCallback(
    (key: string, duration: number, zoom?: number) => {
      const center = layout.centers.get(key);
      if (!center) return false;
      const { width, height } = viewSize();
      const scale = zoom ?? Math.max(getZoom(), OPEN_SCALE);
      setViewport(
        {
          x: width * CENTER_X - center.x * scale,
          y: height / 2.5 - center.y * scale,
          zoom: scale,
        },
        { duration },
      );
      return true;
    },
    [getZoom, layout.centers, setViewport, viewSize],
  );

  /** Brings a node and everything shown under it into view, zooming out only
   * if they do not fit at the current zoom. */
  const revealSubtree = useCallback(
    (key: string) => {
      const shown = subtreeKeys(layout.nodes, key);
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (const node of layout.nodes) {
        if (!shown.has(node.key)) continue;
        left = Math.min(left, node.x);
        top = Math.min(top, node.y);
        right = Math.max(right, node.x + node.width);
        bottom = Math.max(bottom, node.y + node.height);
      }
      if (!Number.isFinite(left)) return;
      const { width, height } = viewSize();
      const fitScale = Math.min(
        (width - 2 * FIT_MARGIN) / Math.max(right - left, 1),
        (height - 2 * FIT_MARGIN) / Math.max(bottom - top, 1),
        maxFitScale ?? SCALE_EXTENT[1],
      );
      const scale = Math.max(
        SCALE_EXTENT[0],
        Math.min(getZoom() || OPEN_SCALE, fitScale),
      );
      setViewport(
        {
          x: width / 2 - ((left + right) / 2) * scale,
          y: height / 2 - ((top + bottom) / 2) * scale,
          zoom: scale,
        },
        { duration: MOVE_MS },
      );
    },
    [getZoom, layout.nodes, maxFitScale, setViewport, viewSize],
  );

  // The first time the graph is shown it goes back to where it was left, or
  // centres the open node; an empty graph starts over.
  const viewportRestoredRef = useRef(false);
  useEffect(() => {
    viewportRestoredRef.current = false;
    lastCenteredIdRef.current = null;
  }, [kept]);
  useEffect(() => {
    if (layout.nodes.length !== 0) return;
    viewportRestoredRef.current = false;
    lastCenteredIdRef.current = null;
  }, [layout.nodes.length]);

  useEffect(() => {
    if (!instance || layout.nodes.length === 0) return;
    if (!viewportRestoredRef.current) {
      viewportRestoredRef.current = true;
      const saved = kept.viewport;
      if (saved) {
        setViewport(saved.value, { duration: 0 });
        lastCenteredIdRef.current = saved.selectedId;
        // Left on the node open now: nothing more to do. Otherwise the camera
        // goes on to the node opened while the graph was hidden.
        if (saved.selectedId === selectedId) return;
      } else {
        // An open node not shown yet is centred once it is.
        if (selectedId && centerOn(selectedId, 0, OPEN_SCALE))
          lastCenteredIdRef.current = selectedId;
        else fit(0);
        return;
      }
    }
    const revealKey = revealKeyRef.current;
    if (revealKey) {
      const waiting =
        loadingKeysRef.current.has(revealKey) || !expandedNodes.has(revealKey);
      if (!waiting) {
        revealKeyRef.current = null;
        if (byKey.get(revealKey)?.hasChildren) {
          revealSubtree(revealKey);
          if (revealKey === selectedId) lastCenteredIdRef.current = selectedId;
          return;
        }
      } else if (revealKey === selectedId) {
        // Its children are on their way; showing them brings it into view.
        lastCenteredIdRef.current = selectedId;
        return;
      }
    }
    if (!selectedId || selectedId === lastCenteredIdRef.current) return;
    // Not shown yet: it is centred when it is.
    if (!centerOn(selectedId, MOVE_MS)) return;
    lastCenteredIdRef.current = selectedId;
    // The node opened last wins over a reveal still waiting for its reads.
    if (revealKeyRef.current !== selectedId) revealKeyRef.current = null;
  }, [
    byKey,
    centerOn,
    expandedNodes,
    fit,
    instance,
    kept,
    layout.nodes.length,
    loadingKeys,
    revealSubtree,
    selectedId,
    setViewport,
  ]);

  const handleMoveEnd = useCallback(
    (_: unknown, viewport: Viewport) => {
      kept.viewport = { value: viewport, selectedId: selectedIdRef.current };
    },
    [kept],
  );

  const zoomBy = (factor: number) => {
    const next = Math.min(
      SCALE_EXTENT[1],
      Math.max(SCALE_EXTENT[0], getZoom() * factor),
    );
    zoomTo(next, { duration: 200 });
  };

  const controls = [
    {
      label: "Zoom in",
      icon: AddRoundedIcon,
      onClick: () => zoomBy(ZOOM_STEP),
    },
    {
      label: "Zoom out",
      icon: RemoveRoundedIcon,
      onClick: () => zoomBy(1 / ZOOM_STEP),
    },
    {
      label: "Show the whole graph",
      icon: FitScreenRoundedIcon,
      onClick: () => fit(MOVE_MS),
    },
    {
      label: "Go to the open node",
      icon: MyLocationRoundedIcon,
      onClick: () => {
        if (!selectedId || centerOn(selectedId, MOVE_MS)) return;
        // Under a closed node: open the path to it, and centre it once shown.
        const path = ancestorKeys(treeData, selectedId);
        if (path.length === 0) return;
        lastCenteredIdRef.current = null;
        setExpandedNodes((previous) => new Set([...previous, ...path]));
      },
    },
  ];
  const hasNodes = layout.nodes.length > 0;

  return (
    <Box
      ref={containerRef}
      sx={{
        position: "relative",
        width: "100%",
        height,
        flex: height === "100%" ? 1 : undefined,
        minHeight: 0,
        overflow: "hidden",
        backgroundColor: palette.surface,
      }}
    >
      <ActionsContext.Provider value={actions}>
        <ReactFlow
          className={`${styles.flow} ${dark ? styles.dark : styles.light}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onInit={setInstance}
          onNodeClick={handleNodeClick}
          onMoveEnd={handleMoveEnd}
          colorMode={dark ? "dark" : "light"}
          style={FLOW_STYLE}
          minZoom={SCALE_EXTENT[0]}
          maxZoom={SCALE_EXTENT[1]}
          onlyRenderVisibleElements
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          panOnScroll={false}
          proOptions={PRO_OPTIONS}
        />
      </ActionsContext.Provider>
      {hasNodes && (
        <Box
          role="toolbar"
          aria-label="Graph view"
          sx={{
            position: "absolute",
            right: 12,
            bottom: 12,
            zIndex: 5,
            display: "flex",
            p: "3px",
            borderRadius: "999px",
            border: "1px solid",
            borderColor: palette.controlBorder,
            backgroundColor: palette.controlFill,
          }}
        >
          {controls.map(({ label, icon: Icon, onClick }) => (
            <Tooltip key={label} title={label} placement="top">
              <IconButton
                size="small"
                aria-label={label}
                onClick={onClick}
                sx={{
                  width: 32,
                  height: 32,
                  color: "text.secondary",
                  "&:hover": { color: "text.primary" },
                }}
              >
                <Icon sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
          ))}
        </Box>
      )}
    </Box>
  );
};

const GraphView = (props: GraphViewProps) => (
  <ReactFlowProvider>
    <GraphViewCanvas {...props} />
  </ReactFlowProvider>
);

export default memo(GraphView);
