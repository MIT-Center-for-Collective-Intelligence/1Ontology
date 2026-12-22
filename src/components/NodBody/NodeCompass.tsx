import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Box,
  Dialog,
  DialogContent,
  IconButton,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import ExploreOutlinedIcon from "@mui/icons-material/ExploreOutlined";
import DonutLargeRoundedIcon from "@mui/icons-material/DonutLargeRounded";
import {
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type FitViewOptions,
  type Node,
  type NodeProps,
  type NodeTypes,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { ICollection, INode } from "@components/types/INode";
import { ONET_COLOR, ONET_TEXT_COLOR } from "@components/lib/CONSTANTS";
import SunburstNav from "@components/components/OntologyComponents/SunburstNav";
import {
  COMPASS,
  CompassAxis,
  computeCompassLayout,
} from "@components/lib/utils/compassLayout";
import {
  FLOW_HANDLE_SIZE,
  handleAt,
  type FlowHandle,
} from "@components/lib/utils/flowHandles";
import { useBackHistory } from "./useBackHistory";

type Props = {
  currentVisibleNode: INode;
  /**
   * Lookup of nearby nodes by id: a title fallback for satellites whose
   * `ILinkNode.title` is missing, and their `oNetTask` flag.
   */
  relatedNodes: { [id: string]: INode };
  /**
   * A cheap signature of which satellites are O*NET tasks. The memoized
   * component compares it so a flag that arrives later re-renders the
   * compass without re-rendering on every cache write.
   */
  onetKey?: string;
  navigateToNode: (nodeId: string) => void;
  /** Height of the compass canvas. Pass a number (px) or any CSS length/calc string. Defaults to 540px. */
  height?: number | string;
  /** When true, strips the outer Paper chrome (rounded corners, shadow, header bar) so the compass fills its container edge-to-edge. */
  borderless?: boolean;
  /**
   * When true, plain wheel/two-finger-swipe no longer zooms — the page
   * scrolls behind the canvas instead. Zoom still works via Cmd/Ctrl+scroll
   * and trackpad pinch. Recommended on embedded pages; off by default.
   */
  requireModifierToZoom?: boolean;
  /**
   * When provided, renders an "Open in Navigator" icon button in the panel
   * header. The callback is invoked on click. Typically used by the platform
   * to deep-link into the standalone /navigate route for the focused node.
   */
  onOpenInNavigator?: (view: ExplorerView) => void;
  /** Ontology app used to load the sunburst. The view switch is hidden without it. */
  appName?: string;
  /**
   * An element that can sit over the top of the compass, such as the node
   * page's sticky title bar once the page is scrolled. When a node opens,
   * the compass fits into the part of its canvas this element leaves visible.
   */
  coveredBy?: React.RefObject<HTMLElement | null>;
  /**
   * The Back button's history, kept by the page (useBackHistory) so that it
   * outlasts the compass, which the node page rebuilds each time it shows a
   * node it has to read first. Without it the compass keeps its own.
   */
  backTo?: string | null;
  onBack?: () => void;
};

type ExplorerView = "compass" | "sunburst";

const DEFAULT_HEIGHT = 540;

// Every box has a fixed size, so the compass gives React Flow the sizes and
// handle positions itself instead of waiting for the browser to measure
// them. A measurement that arrives just before new node objects replace the
// old ones is thrown away, and a box whose size never changes is not
// measured again: the center box and the side headings then stayed hidden,
// with no arrows, until the compass was remounted.
const CENTER_HANDLES: FlowHandle[] = (
  [Position.Top, Position.Right, Position.Bottom, Position.Left] as const
).map((position) =>
  handleAt(COMPASS.CW, COMPASS.CH, position, "source", position),
);
// The DOM handles match those positions exactly: React Flow's CSS gives a
// handle a 5px minimum size, which would shift the arrow ends.
const HANDLE_STYLE: React.CSSProperties = {
  opacity: 0,
  background: "transparent",
  border: "none",
  width: FLOW_HANDLE_SIZE,
  height: FLOW_HANDLE_SIZE,
  minWidth: 0,
  minHeight: 0,
  pointerEvents: "none",
};

// The compass is drawn at its natural size and only shrinks when it has to:
// zooming in past 1× just made a node with few links look huge.
const FIT_PADDING = 20;
const FIT_MIN_ZOOM = 0.5;
const FIT_MAX_ZOOM = 1;
const fitPadding = (coveredTop = 0) => ({
  top: `${FIT_PADDING + coveredTop}px` as const,
  right: `${FIT_PADDING}px` as const,
  bottom: `${FIT_PADDING}px` as const,
  left: `${FIT_PADDING}px` as const,
});
const BASE_FIT: FitViewOptions = {
  padding: fitPadding(),
  minZoom: FIT_MIN_ZOOM,
  maxZoom: FIT_MAX_ZOOM,
};

/** How much of the canvas's top `cover` hides, at most half of it. */
export function coveredTopOf(
  cover: HTMLElement | null | undefined,
  canvas: HTMLElement | null | undefined,
): number {
  if (!cover || !canvas) return 0;
  const c = cover.getBoundingClientRect();
  const r = canvas.getBoundingClientRect();
  const sideBySide = c.right <= r.left || c.left >= r.right;
  if (sideBySide || c.top > r.top) return 0;
  return Math.round(Math.min(Math.max(c.bottom - r.top, 0), r.height / 2));
}

// Shared "glass" surface used by the bottom-right Controls, the top-left
// Back button, and the bottom-center info pill — for visual consistency.
const WIDGET_BG_DARK = "rgba(13,17,23,0.82)";
const WIDGET_BG_LIGHT = "rgba(255,255,255,0.92)";
const WIDGET_SHADOW_DARK =
  "0 6px 20px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)";
const WIDGET_SHADOW_LIGHT =
  "0 6px 20px rgba(0,0,0,0.10), 0 0 0 1px rgba(0,0,0,0.05)";
const WIDGET_HOVER_DARK = "rgba(255,255,255,0.06)";
const WIDGET_HOVER_LIGHT = "rgba(0,0,0,0.04)";

const AXIS_META: Record<
  CompassAxis,
  { prefix: string; label: string; suffix: string }
> = {
  left: { prefix: "◀", label: "Generalizations", suffix: "" },
  right: { prefix: "", label: "Specializations", suffix: "▶" },
  top: { prefix: "▲", label: "Is Part Of", suffix: "" },
  bottom: { prefix: "▼", label: "Parts", suffix: "" },
};

const formatAxisPrimary = (axis: CompassAxis, count: number): string => {
  const m = AXIS_META[axis];
  return [m.prefix, m.label, `(${count})`, m.suffix].filter(Boolean).join(" ");
};

const targetSide: Record<CompassAxis, Position> = {
  left: Position.Right,
  right: Position.Left,
  top: Position.Bottom,
  bottom: Position.Top,
};

const flattenIds = (cols: ICollection[] | undefined | null): string[] => {
  if (!Array.isArray(cols)) return [];
  return cols
    .flatMap((c) => c?.nodes || [])
    .map((n) => n?.id)
    .filter((id): id is string => !!id);
};

/** Which satellites are O*NET tasks; see the `onetKey` prop. */
export function compassONetKey(
  node: INode | null | undefined,
  relatedNodes: { [id: string]: INode },
): string {
  if (!node) return "";
  const ids = [
    ...flattenIds(node.generalizations),
    ...flattenIds(node.specializations),
    ...flattenIds(node.properties?.parts as ICollection[] | undefined),
    ...flattenIds(node.properties?.isPartOf as ICollection[] | undefined),
    ...(node.resolvedParts ?? []).map((p) => p?.id),
  ].filter((id): id is string => !!id);
  return ids
    .map((id) => `${id}:${relatedNodes[id]?.oNetTask ? 1 : 0}`)
    .join("|");
}

// ──────────────────────────────────────────────────────────
// Custom node types
// ──────────────────────────────────────────────────────────

type CenterData = { title: string };

const CenterNode: React.FC<NodeProps> = ({ data }) => {
  const d = data as unknown as CenterData;
  return (
    <Box
      sx={{
        width: COMPASS.CW,
        height: COMPASS.CH,
        boxSizing: "border-box",
        borderRadius: "16px",
        background: (t) =>
          t.palette.mode === "dark"
            ? `${t.palette.primary.main}1a`
            : `${t.palette.primary.main}10`,
        border: (t) => `2px solid ${t.palette.primary.main}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "10px 18px",
        userSelect: "none",
      }}
      title={d.title}
    >
      <Box
        component="span"
        sx={{
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
          textAlign: "center",
          lineHeight: 1.25,
          fontSize: "14px",
          fontWeight: 700,
          color: (t) => t.palette.text.primary,
        }}
      >
        {d.title}
      </Box>
      {(["Top", "Right", "Bottom", "Left"] as const).map((side) => (
        <Handle
          key={side}
          type="source"
          position={Position[side]}
          id={side.toLowerCase()}
          isConnectable={false}
          style={HANDLE_STYLE}
        />
      ))}
    </Box>
  );
};

type SatelliteData = {
  title: string;
  color: string;
  axis: CompassAxis;
  nodeId: string;
  /** O*NET tasks keep the axis color on their edge, orange border and text. */
  onet: boolean;
};

const SatelliteNode: React.FC<NodeProps> = ({ data }) => {
  const d = data as unknown as SatelliteData;
  return (
    <Box
      sx={{
        width: COMPASS.N1W,
        height: COMPASS.N1H,
        boxSizing: "border-box",
        borderRadius: "10px",
        background: (t) =>
          t.palette.mode === "dark"
            ? "rgba(22,27,34,0.92)"
            : "rgba(255,255,255,0.98)",
        border: `1.5px solid ${d.onet ? ONET_COLOR : d.color}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "6px 10px",
        cursor: "pointer",
        userSelect: "none",
        transition: "background-color 0.15s ease",
        "&:hover": {
          background: (t) =>
            d.onet
              ? t.palette.mode === "dark"
                ? WIDGET_HOVER_DARK
                : WIDGET_HOVER_LIGHT
              : t.palette.mode === "dark"
                ? `${d.color}22`
                : `${d.color}14`,
        },
      }}
      title={d.title}
    >
      <Box
        component="span"
        sx={{
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
          textAlign: "center",
          lineHeight: 1.2,
          fontSize: "11px",
          fontWeight: d.onet ? 700 : 500,
          // The card is white in light mode, where the brighter orange is
          // hard to read.
          color: (t) =>
            d.onet
              ? t.palette.mode === "dark"
                ? ONET_COLOR
                : ONET_TEXT_COLOR
              : t.palette.text.primary,
        }}
      >
        {d.title}
      </Box>
      <Handle
        type="target"
        position={targetSide[d.axis]}
        isConnectable={false}
        style={HANDLE_STYLE}
      />
    </Box>
  );
};

type LabelData = {
  primary: string;
  secondary?: string;
  color: string;
  axis: CompassAxis;
  clickable: boolean;
};

// A side's heading, centered above its column (or beside its row).
const LabelNode: React.FC<NodeProps> = ({ data }) => {
  const d = data as unknown as LabelData;
  return (
    <Box
      sx={{
        width: COMPASS.LABEL_W,
        height: COMPASS.LABEL_H,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        color: d.color,
        textTransform: "uppercase",
        opacity: d.clickable ? 0.95 : 0.7,
        cursor: d.clickable ? "pointer" : "default",
        userSelect: "none",
        whiteSpace: "nowrap",
        transition: "opacity 0.18s ease",
        "&:hover": d.clickable ? { opacity: 1 } : {},
      }}
    >
      <Box
        component="span"
        sx={{
          fontSize: "12px",
          fontWeight: 700,
          letterSpacing: "1.2px",
          lineHeight: 1.1,
        }}
      >
        {d.primary}
      </Box>
      {d.secondary && (
        <Box
          component="span"
          sx={{
            fontSize: "10px",
            fontWeight: 600,
            letterSpacing: "1px",
            opacity: 0.8,
            mt: 0.4,
            lineHeight: 1,
          }}
        >
          {d.secondary}
        </Box>
      )}
    </Box>
  );
};

const nodeTypes: NodeTypes = {
  center: CenterNode,
  satellite: SatelliteNode,
  label: LabelNode,
};

// ──────────────────────────────────────────────────────────
// Main component
// ──────────────────────────────────────────────────────────

const NodeCompass: React.FC<Props> = ({
  currentVisibleNode,
  relatedNodes,
  navigateToNode,
  height = DEFAULT_HEIGHT,
  borderless = false,
  requireModifierToZoom = false,
  onOpenInNavigator,
  appName,
  coveredBy,
  backTo,
  onBack,
}) => {
  const [explorerView, setExplorerView] = useState<ExplorerView>("compass");
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  const axisColors: Record<CompassAxis, string> = useMemo(
    () => ({
      left: isDark ? "#bc8cff" : "#8250df",
      right: theme.palette.primary.main,
      top: theme.palette.warning.main,
      bottom: theme.palette.success.main,
    }),
    [
      theme.palette.primary.main,
      theme.palette.warning.main,
      theme.palette.success.main,
      isDark,
    ],
  );

  // Parts come from the node's stored `resolvedParts` snapshot
  const ids = useMemo(() => {
    const resolved = currentVisibleNode.resolvedParts;
    const partIds = Array.isArray(resolved)
      ? resolved
          .map((p) => p?.id)
          .filter((id): id is string => !!id)
      : flattenIds(
          currentVisibleNode.properties?.parts as ICollection[] | undefined,
        );
    return {
      left: flattenIds(currentVisibleNode.generalizations),
      right: flattenIds(currentVisibleNode.specializations),
      top: flattenIds(
        currentVisibleNode.properties?.isPartOf as ICollection[] | undefined,
      ),
      bottom: partIds,
    };
  }, [currentVisibleNode]);

  const layout = useMemo(
    () =>
      computeCompassLayout({
        centerId: currentVisibleNode.id,
        leftIds: ids.left,
        rightIds: ids.right,
        topIds: ids.top,
        bottomIds: ids.bottom,
      }),
    [currentVisibleNode.id, ids],
  );

  // Title map sourced directly from the focused node's own link arrays.
  // ILinkNode carries an optional `title` field — when present, we use it
  // instantly (no cache round-trip, no "…" flash).
  const linkTitles = useMemo<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    const collect = (cols?: ICollection[] | null) => {
      if (!Array.isArray(cols)) return;
      for (const c of cols) {
        for (const n of c?.nodes || []) {
          if (n?.id && n?.title) m[n.id] = n.title;
        }
      }
    };
    collect(currentVisibleNode.generalizations);
    collect(currentVisibleNode.specializations);
    collect(
      currentVisibleNode.properties?.isPartOf as ICollection[] | undefined,
    );
    collect(currentVisibleNode.properties?.parts as ICollection[] | undefined);
    for (const p of currentVisibleNode.resolvedParts ?? []) {
      if (p?.id && p?.title) m[p.id] = p.title;
    }
    return m;
  }, [currentVisibleNode]);

  const { nodes, edges } = useMemo(() => {
    const ns: Node[] = [];
    const es: Edge[] = [];

    ns.push({
      id: "__center__",
      type: "center",
      position: {
        x: layout.center.x - layout.center.w / 2,
        y: layout.center.y - layout.center.h / 2,
      },
      data: { title: currentVisibleNode.title } as unknown as Record<
        string,
        unknown
      >,
      measured: { width: layout.center.w, height: layout.center.h },
      handles: CENTER_HANDLES,
      draggable: false,
      selectable: false,
    });

    layout.satellites.forEach((s) => {
      const id = `sat-${s.axis}-${s.id}`;
      ns.push({
        id,
        type: "satellite",
        position: { x: s.x - s.w / 2, y: s.y - s.h / 2 },
        data: {
          title: linkTitles[s.id] || relatedNodes[s.id]?.title || "…",
          color: axisColors[s.axis],
          axis: s.axis,
          nodeId: s.id,
          onet: !!relatedNodes[s.id]?.oNetTask,
        } as unknown as Record<string, unknown>,
        measured: { width: s.w, height: s.h },
        handles: [handleAt(s.w, s.h, targetSide[s.axis], "target")],
        draggable: false,
        selectable: false,
      });
      es.push({
        id: `e-${id}`,
        source: "__center__",
        sourceHandle: s.axis,
        target: id,
        type: "default",
        animated: false,
        style: {
          stroke: axisColors[s.axis],
          strokeWidth: 1.8,
          strokeOpacity: 0.7,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: axisColors[s.axis],
          width: 18,
          height: 18,
        },
      });
    });

    layout.labels.forEach((lbl) => {
      const total = ids[lbl.axis].length;
      const ov = layout.overflow.find((o) => o.axis === lbl.axis);
      const primary = formatAxisPrimary(lbl.axis, total);
      const secondary = ov ? `(+${ov.total - ov.shown} more)` : undefined;

      ns.push({
        id: `lbl-${lbl.axis}`,
        type: "label",
        // React Flow places a node by its top-left corner.
        position: { x: lbl.x - lbl.w / 2, y: lbl.y - lbl.h / 2 },
        data: {
          primary,
          secondary,
          color: axisColors[lbl.axis],
          axis: lbl.axis,
          clickable: !!ov,
        } as unknown as Record<string, unknown>,
        measured: { width: lbl.w, height: lbl.h },
        handles: [],
        draggable: false,
        selectable: false,
      });
    });

    return { nodes: ns, edges: es };
  }, [
    layout,
    axisColors,
    currentVisibleNode.title,
    linkTitles,
    relatedNodes,
    ids,
  ]);

  const [overflowAxis, setOverflowAxis] = useState<CompassAxis | null>(null);

  // The Back button: the page's history when it keeps one, which outlasts
  // the compass; otherwise the compass's own (does not interfere with the
  // platform's URL hash navigation).
  const ownHistory = useBackHistory(currentVisibleNode, navigateToNode);
  const canGoBack = onBack ? !!backTo : !!ownHistory.backTo;
  const handleBack = onBack ?? ownHistory.goBack;

  // ReactFlow instance is stashed in a ref (not state) so `onInit` doesn't
  // trigger an extra render on mount. The effect below reads it after commit.
  const rfInstanceRef = useRef<ReactFlowInstance | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  // The sunburst replaces React Flow in the canvas, and the instance above is
  // then of a flow that is gone: nothing is fitted until it is back.
  const compassShownRef = useRef(true);
  compassShownRef.current = !(explorerView === "sunburst" && !!appName);
  // The user has panned or zoomed since the compass was last fitted: a
  // change in the canvas's size then keeps their view.
  const userMovedRef = useRef(false);

  const fit = useCallback(
    (duration?: number) => {
      const inst = rfInstanceRef.current;
      if (!inst || !compassShownRef.current) return;
      userMovedRef.current = false;
      const coveredTop = coveredTopOf(coveredBy?.current, canvasRef.current);
      void inst.fitView({
        ...BASE_FIT,
        padding: fitPadding(coveredTop),
        duration,
      });
    },
    [coveredBy],
  );

  // Re-fit when the focused node changes. React Flow already has the new
  // nodes, with their sizes, by the time this runs.
  useEffect(() => {
    fit(320);
  }, [currentVisibleNode.id, nodes.length, fit]);

  // Re-fit when the canvas changes size (the window, or the panel beside the
  // page, resized), unless the user has moved the view since the last fit.
  // Once a frame at most; a canvas hidden (size 0) is left alone.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    let size = { w: canvas.clientWidth, h: canvas.clientHeight };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h || (w === size.w && h === size.h)) return;
      size = { w, h };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!userMovedRef.current) fit();
      });
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [fit]);

  // A move the user makes has an event; a fit (from code) has none, and nor
  // has a zoom from the zoom buttons, which are the user's too.
  const onMoveStart = useCallback((event: MouseEvent | TouchEvent | null) => {
    if (event) userMovedRef.current = true;
  }, []);
  const onZoomButton = useCallback(() => {
    userMovedRef.current = true;
  }, []);
  // The fit button fits as the compass does, clear of what covers it.
  const onFitButton = useCallback(() => fit(), [fit]);

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: Node) => {
      if (node.type === "satellite") {
        const sid = (node.data as unknown as SatelliteData)?.nodeId;
        if (sid) navigateToNode(sid);
      } else if (node.type === "label") {
        const d = node.data as unknown as LabelData;
        if (d.clickable) setOverflowAxis(d.axis);
      }
    },
    [navigateToNode],
  );

  const titleOf = useCallback(
    (id: string): string => linkTitles[id] || relatedNodes[id]?.title || "…",
    [linkTitles, relatedNodes],
  );

  const showSunburst = explorerView === "sunburst" && !!appName;

  return (
    <Paper
      id="property-compass"
      elevation={borderless ? 0 : 9}
      sx={{
        borderRadius: borderless ? 0 : "30px",
        borderBottomRightRadius: borderless ? 0 : "18px",
        borderBottomLeftRadius: borderless ? 0 : "18px",
        width: "100%",
        height: borderless ? "100%" : "auto",
        overflow: "hidden",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        background: borderless ? "transparent" : undefined,
        // React Flow controls — glass surface, no hard border
        "& .react-flow__controls": {
          background: (t) =>
            t.palette.mode === "dark" ? WIDGET_BG_DARK : WIDGET_BG_LIGHT,
          backdropFilter: "blur(8px)",
          boxShadow: (t) =>
            t.palette.mode === "dark"
              ? WIDGET_SHADOW_DARK
              : WIDGET_SHADOW_LIGHT,
          border: "none",
          borderRadius: "12px",
          overflow: "hidden",
        },
        "& .react-flow__controls-button": {
          background: "transparent",
          border: "none",
          borderBottom: (t) =>
            `1px solid ${
              t.palette.mode === "dark"
                ? "rgba(255,255,255,0.05)"
                : "rgba(0,0,0,0.05)"
            }`,
          "&:last-of-type": { borderBottom: "none" },
          color: (t) => t.palette.text.primary,
          width: 32,
          height: 32,
          transition: "background 0.15s ease",
          "& svg": { fill: "currentColor", width: 14, height: 14 },
          "&:hover": {
            background: (t) =>
              t.palette.mode === "dark"
                ? WIDGET_HOVER_DARK
                : WIDGET_HOVER_LIGHT,
          },
        },
      }}
    >
      {!borderless && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            background: (t) =>
              t.palette.mode === "dark" ? "#242425" : "#d0d5dd",
            p: 3,
            gap: "10px",
          }}
        >
          <Typography
            sx={{
              fontSize: "20px",
              fontWeight: 500,
              fontFamily: "Roboto, sans-serif",
              padding: "4px",
              flex: 1,
            }}
          >
            {showSunburst ? "Sunburst" : "Compass Explorer"}
          </Typography>
          {appName && (
            <ToggleButtonGroup
              value={explorerView}
              exclusive
              size="small"
              onChange={(_, value: ExplorerView | null) => {
                if (value) setExplorerView(value);
              }}
              aria-label="Explorer view"
              sx={{
                borderRadius: "999px",
                height: 32,
                p: "3px",
                boxSizing: "border-box",
                background: (t) =>
                  t.palette.mode === "dark"
                    ? alpha("#ffffff", 0.06)
                    : alpha("#000000", 0.05),
                "& .MuiToggleButtonGroup-grouped": {
                  border: "none",
                },
                "& .MuiToggleButton-root": {
                  border: "none",
                  borderRadius: "999px !important",
                  px: 1.5,
                  py: 0,
                  height: "100%",
                  gap: 0.6,
                  textTransform: "none",
                  fontSize: "12px",
                  fontWeight: 600,
                  lineHeight: 1,
                  "& svg": { fontSize: 16, mr: 0 },
                  color: "text.secondary",
                  "&.Mui-selected": {
                    color: "#ffffff",
                    background:
                      "linear-gradient(180deg, #ffb15c 0%, #ff8a1f 100%)",
                    "&:hover": {
                      background:
                        "linear-gradient(180deg, #ffb15c 0%, #ff8a1f 100%)",
                    },
                  },
                },
              }}
            >
              <ToggleButton value="compass">
                <ExploreOutlinedIcon sx={{ fontSize: 16 }} />
                Compass
              </ToggleButton>
              <ToggleButton value="sunburst">
                <DonutLargeRoundedIcon sx={{ fontSize: 16 }} />
                Sunburst
              </ToggleButton>
            </ToggleButtonGroup>
          )}
          {onOpenInNavigator && (
            <IconButton
              size="small"
              onClick={() =>
                onOpenInNavigator(showSunburst ? "sunburst" : "compass")
              }
              sx={{
                height: 32,
                px: 1.5,
                gap: 0.6,
                borderRadius: 999,
                color: "text.secondary",
                background: (t) =>
                  t.palette.mode === "dark"
                    ? alpha("#ffffff", 0.04)
                    : alpha("#000000", 0.03),
                border: (t) =>
                  `1px solid ${
                    t.palette.mode === "dark"
                      ? alpha("#ffffff", 0.1)
                      : alpha("#000000", 0.1)
                  }`,
                transition: "border-color 0.18s ease, background 0.18s ease",
                "& svg": { fontSize: 16 },
                "&:hover": {
                  borderColor: (t) => t.palette.primary.main,
                  background: (t) => alpha(t.palette.primary.main, 0.08),
                },
              }}
            >
              <OpenInNewRoundedIcon />
              <Typography
                component="span"
                sx={{
                  fontSize: "12px",
                  fontWeight: 500,
                  letterSpacing: 0.2,
                  lineHeight: 1,
                  color: "inherit",
                }}
              >
                Open in Navigator
              </Typography>
            </IconButton>
          )}
        </Box>
      )}
      <Box
        ref={canvasRef}
        sx={{
          width: "100%",
          height: borderless ? "100%" : height,
          flex: borderless ? 1 : "none",
          minHeight: 0,
          background: (t) =>
            t.palette.mode === "dark" ? "#0d1117" : "#fafbfc",
          position: "relative",
          ...(showSunburst
            ? { display: "flex", flexDirection: "column" }
            : {}),
        }}
      >
        {showSunburst && appName ? (
          <SunburstNav
            node={currentVisibleNode}
            appName={appName}
            onNavigate={navigateToNode}
          />
        ) : (
        <>
        <ReactFlowProvider>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodeClick={onNodeClick}
            onMoveStart={onMoveStart}
            onInit={(inst) => {
              rfInstanceRef.current = inst;
              // The first fit ignores what covers the canvas; redo it.
              fit();
            }}
            fitView
            fitViewOptions={BASE_FIT}
            minZoom={0.25}
            maxZoom={2}
            panOnDrag
            zoomOnScroll={!requireModifierToZoom}
            preventScrolling={!requireModifierToZoom}
            zoomActivationKeyCode={
              requireModifierToZoom ? ["Meta", "Control"] : undefined
            }
            zoomOnPinch
            zoomOnDoubleClick={false}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            proOptions={{ hideAttribution: true }}
          >
            <Controls
              showInteractive={false}
              position="bottom-right"
              onZoomIn={onZoomButton}
              onZoomOut={onZoomButton}
              onFitView={onFitButton}
            />
          </ReactFlow>
        </ReactFlowProvider>

        {/* Back button — top-left, glass surface */}
        <Tooltip
          title={canGoBack ? "" : "Nothing to go back to"}
          placement="right"
        >
          <span
            style={{
              position: "absolute",
              top: 12,
              left: 12,
              zIndex: 10,
              display: "inline-flex",
            }}
          >
            <IconButton
              size="small"
              onClick={handleBack}
              disabled={!canGoBack}
              sx={{
                height: 32,
                px: 1.25,
                gap: 0.5,
                borderRadius: "10px",
                color: "text.primary",
                background: (t) =>
                  t.palette.mode === "dark" ? WIDGET_BG_DARK : WIDGET_BG_LIGHT,
                backdropFilter: "blur(8px)",
                boxShadow: (t) =>
                  t.palette.mode === "dark"
                    ? WIDGET_SHADOW_DARK
                    : WIDGET_SHADOW_LIGHT,
                transition: "background 0.15s ease, opacity 0.15s ease",
                "& svg": {
                  fontSize: 18,
                  transition: "transform 0.15s ease",
                },
                "&:hover": {
                  background: (t) =>
                    t.palette.mode === "dark"
                      ? "rgba(13,17,23,0.95)"
                      : "rgba(255,255,255,1)",
                  "& svg": { transform: "translateX(-2px)" },
                },
                "&.Mui-disabled": {
                  opacity: 0.45,
                  color: "text.disabled",
                  background: (t) =>
                    t.palette.mode === "dark"
                      ? WIDGET_BG_DARK
                      : WIDGET_BG_LIGHT,
                  boxShadow: (t) =>
                    t.palette.mode === "dark"
                      ? WIDGET_SHADOW_DARK
                      : WIDGET_SHADOW_LIGHT,
                },
              }}
            >
              <ArrowBackRoundedIcon />
              <Typography
                component="span"
                sx={{
                  fontSize: "12px",
                  fontWeight: 500,
                  letterSpacing: 0.2,
                  lineHeight: 1,
                }}
              >
                Back
              </Typography>
            </IconButton>
          </span>
        </Tooltip>

        {/* Info pill — bottom-left, glass surface */}
        <Box
          sx={{
            position: "absolute",
            bottom: 12,
            left: 12,
            zIndex: 10,
            display: "flex",
            alignItems: "center",
            gap: 0.75,
            px: 1.75,
            py: 0.6,
            fontSize: "11px",
            fontWeight: 500,
            letterSpacing: 0.2,
            color: "text.secondary",
            background: (t) =>
              t.palette.mode === "dark" ? WIDGET_BG_DARK : WIDGET_BG_LIGHT,
            backdropFilter: "blur(8px)",
            boxShadow: (t) =>
              t.palette.mode === "dark"
                ? WIDGET_SHADOW_DARK
                : WIDGET_SHADOW_LIGHT,
            borderRadius: "999px",
            whiteSpace: "nowrap",
            pointerEvents: "none",
            userSelect: "none",
          }}
        >
          <InfoOutlinedIcon sx={{ fontSize: 13, opacity: 0.7 }} />
          Click a node to navigate · Drag to pan ·{" "}
          {requireModifierToZoom
            ? "⌘-scroll or pinch to zoom"
            : "Scroll to zoom"}
        </Box>
        </>
        )}
      </Box>

      <Dialog
        open={overflowAxis !== null}
        onClose={() => setOverflowAxis(null)}
        maxWidth="sm"
        fullWidth
        PaperProps={{
          sx: {
            borderRadius: "20px",
            overflow: "hidden",
            backgroundImage: "none",
            background: (t) =>
              t.palette.mode === "dark" ? "#0a0b0d" : "#ffffff",
            border: (t) =>
              `1px solid ${
                t.palette.mode === "dark"
                  ? alpha("#ffffff", 0.06)
                  : t.palette.divider
              }`,
            boxShadow: (t) =>
              t.palette.mode === "dark"
                ? "0 24px 60px rgba(0,0,0,0.6)"
                : "0 24px 60px rgba(0,0,0,0.12)",
          },
        }}
      >
        {overflowAxis &&
          (() => {
            const color = axisColors[overflowAxis];
            const cleanLabel = AXIS_META[overflowAxis].label;
            const allIds = ids[overflowAxis];

            return (
              <>
                <Box
                  sx={{
                    display: "flex",
                    alignItems: "baseline",
                    gap: 1,
                    px: 2.5,
                    py: 2,
                    borderBottom: (t) =>
                      `1px solid ${
                        t.palette.mode === "dark"
                          ? alpha("#ffffff", 0.08)
                          : alpha("#000000", 0.08)
                      }`,
                  }}
                >
                  <Typography
                    sx={{
                      fontSize: "1rem",
                      fontWeight: 600,
                      letterSpacing: 0.2,
                    }}
                  >
                    {cleanLabel}
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: "0.82rem",
                      fontWeight: 500,
                      color: "text.secondary",
                      fontVariantNumeric: "tabular-nums",
                      flex: 1,
                    }}
                  >
                    ({allIds.length} {allIds.length === 1 ? "node" : "nodes"})
                  </Typography>
                  <IconButton
                    size="small"
                    onClick={() => setOverflowAxis(null)}
                    sx={{
                      alignSelf: "center",
                      color: "text.secondary",
                      "&:hover": { color: "text.primary" },
                    }}
                  >
                    <CloseRoundedIcon fontSize="small" />
                  </IconButton>
                </Box>

                <DialogContent
                  sx={{
                    p: 1.5,
                    "&::-webkit-scrollbar": { width: 8 },
                    "&::-webkit-scrollbar-track": { background: "transparent" },
                    "&::-webkit-scrollbar-thumb": {
                      background: (t) =>
                        t.palette.mode === "dark"
                          ? alpha("#ffffff", 0.12)
                          : alpha("#000000", 0.18),
                      borderRadius: 4,
                      transition: "background 0.15s ease",
                    },
                    "&::-webkit-scrollbar-thumb:hover": {
                      background: (t) =>
                        t.palette.mode === "dark"
                          ? alpha("#ffffff", 0.22)
                          : alpha("#000000", 0.32),
                    },
                    scrollbarWidth: "thin",
                    scrollbarColor: (t) =>
                      t.palette.mode === "dark"
                        ? `${alpha("#ffffff", 0.12)} transparent`
                        : `${alpha("#000000", 0.18)} transparent`,
                  }}
                >
                  <Stack spacing={0.5}>
                    {allIds.map((id, idx) => (
                      <Box
                        key={id}
                        onClick={() => {
                          setOverflowAxis(null);
                          navigateToNode(id);
                        }}
                        sx={{
                          display: "flex",
                          alignItems: "center",
                          gap: 1.5,
                          px: 1.5,
                          py: 1.1,
                          borderRadius: "12px",
                          cursor: "pointer",
                          transition: "background-color 0.15s ease",
                          "&:hover": {
                            background: alpha(color, 0.1),
                            "& .compass-overflow-chevron": {
                              opacity: 1,
                              transform: "translateX(0)",
                            },
                          },
                        }}
                      >
                        <Box
                          sx={{
                            minWidth: 28,
                            height: 22,
                            px: 0.75,
                            borderRadius: "7px",
                            background: alpha(color, 0.13),
                            color: color,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            fontVariantNumeric: "tabular-nums",
                            flexShrink: 0,
                          }}
                        >
                          {idx + 1}
                        </Box>
                        <Typography
                          sx={{
                            flex: 1,
                            fontSize: "0.9rem",
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            color: "text.primary",
                          }}
                        >
                          {titleOf(id)}
                        </Typography>
                        <ChevronRightRoundedIcon
                          className="compass-overflow-chevron"
                          sx={{
                            fontSize: 20,
                            color: color,
                            opacity: 0,
                            transform: "translateX(-6px)",
                            transition:
                              "opacity 0.18s ease, transform 0.18s ease",
                            flexShrink: 0,
                          }}
                        />
                      </Box>
                    ))}
                  </Stack>
                </DialogContent>
              </>
            );
          })()}
      </Dialog>
    </Paper>
  );
};

// Custom comparator: rerender only when the focused node changes (by ref).
// `relatedNodes`, `navigateToNode`, and `onOpenInNavigator` reference churn
// is intentionally ignored — the compass captures the last refs at the time
// of the last `currentVisibleNode` change and lives with them until the next.
export default React.memo(NodeCompass, (prev, next) => {
  return (
    prev.currentVisibleNode === next.currentVisibleNode &&
    prev.borderless === next.borderless &&
    prev.requireModifierToZoom === next.requireModifierToZoom &&
    prev.height === next.height &&
    prev.appName === next.appName &&
    prev.onetKey === next.onetKey &&
    prev.coveredBy === next.coveredBy &&
    prev.backTo === next.backTo &&
    prev.onBack === next.onBack
  );
});
