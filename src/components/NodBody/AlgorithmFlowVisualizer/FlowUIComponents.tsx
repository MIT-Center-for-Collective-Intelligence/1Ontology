import React, { useEffect, useState } from "react";
import {
  MiniMap,
  Panel,
  useReactFlow,
  useStore,
  useViewport,
} from "@xyflow/react";
import {
  Autocomplete,
  Box,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import FitScreenRoundedIcon from "@mui/icons-material/FitScreenRounded";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { IActivity, IAlgorithm } from "@components/types/INode";
import { FlowNode, Kind, conditionText, kindColor } from "./FlowGenerator";
import { KIND_LABEL, KindIcon, KindTile, useSurface } from "./NodeComponent";
import { StepPatch } from "./flowEdits";

export const PANEL_WIDTH = 320;

/** Frosted card used by every overlay panel on the canvas. */
const glass = (dark: boolean): React.CSSProperties => ({
  background: dark ? "rgba(30, 34, 40, 0.82)" : "rgba(255, 255, 255, 0.85)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  border: `1px solid ${dark ? "#343a44" : "#e3e7ec"}`,
  borderRadius: 10,
  boxShadow: dark
    ? "0 1px 2px rgba(0,0,0,0.5), 0 6px 16px rgba(0,0,0,0.35)"
    : "0 1px 2px rgba(16,24,40,0.06), 0 6px 16px rgba(16,24,40,0.06)",
});

const PanelTitle: React.FC<{ children: string }> = ({ children }) => (
  <Typography
    sx={{
      fontSize: 10.5,
      fontWeight: 700,
      letterSpacing: 0.6,
      textTransform: "uppercase",
      color: "text.secondary",
    }}
  >
    {children}
  </Typography>
);

interface ControlPanelProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitView: () => void;
  /** Extra right margin while the properties panel is open. */
  offsetRight?: number;
}

/** Zoom levels this close to a limit count as at it (zoom is a float). */
const ZOOM_EPSILON = 0.001;

/**
 * Zoom toolbar in the canvas' top-right corner: one frosted bar, like the
 * legend across from it. Zoom out, the zoom level, zoom in, then fit. The
 * level is a button too: it goes back to 100%. A button that can go no
 * further (at the smallest or largest zoom) is greyed out.
 */
export const ControlPanel: React.FC<ControlPanelProps> = ({
  onZoomIn,
  onZoomOut,
  onFitView,
  offsetRight = 0,
}) => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const { zoom } = useViewport();
  const { zoomTo } = useReactFlow();
  const minZoom = useStore((s) => s.minZoom);
  const maxZoom = useStore((s) => s.maxZoom);
  const atMin = zoom <= minZoom + ZOOM_EPSILON;
  const atMax = zoom >= maxZoom - ZOOM_EPSILON;
  const percent = Math.round(zoom * 100);

  const ink = dark ? "#c9d1d9" : "#4b5563";
  const hover = dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.06)";
  const press = dark ? "rgba(255,255,255,0.14)" : "rgba(15,23,42,0.1)";
  const buttonSx = {
    width: 30,
    height: 30,
    p: 0,
    borderRadius: "7px",
    color: ink,
    transition: "background-color 120ms, color 120ms, transform 80ms",
    "&:hover": { bgcolor: hover, color: dark ? "#f0f3f6" : "#111827" },
    "&:active": { bgcolor: press, transform: "scale(0.94)" },
    "&.Mui-disabled": { color: ink, opacity: 0.35 },
    "&.Mui-focusVisible": {
      outline: `2px solid ${theme.palette.primary.main}`,
      outlineOffset: 1,
    },
    "& svg": { fontSize: 18 },
  };
  const divider = (
    <Box
      aria-hidden
      sx={{
        width: "1px",
        height: 18,
        mx: "3px",
        bgcolor: dark ? "#3a414c" : "#e3e7ec",
      }}
    />
  );

  return (
    <Panel
      position="top-right"
      style={{
        ...glass(dark),
        display: "flex",
        alignItems: "center",
        gap: 2,
        padding: 3,
        margin: 12,
        marginRight: 12 + offsetRight,
      }}
    >
      <Box
        role="toolbar"
        aria-label="Zoom"
        sx={{ display: "flex", alignItems: "center", gap: "2px" }}
      >
        <Tooltip title="Zoom out" placement="bottom">
          {/* a span keeps the tooltip working on a disabled button */}
          <span>
            <IconButton
              aria-label="Zoom out"
              onClick={onZoomOut}
              disabled={atMin}
              sx={buttonSx}
            >
              <RemoveRoundedIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip
          title={percent === 100 ? "Actual size" : "Back to 100%"}
          placement="bottom"
        >
          <Box
            component="button"
            type="button"
            aria-label={`Zoom ${percent}%, back to 100%`}
            onClick={() => zoomTo(1, { duration: 200 })}
            sx={{
              ...buttonSx,
              width: 52,
              border: 0,
              bgcolor: "transparent",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: "0.01em",
              fontVariantNumeric: "tabular-nums",
              "&:focus-visible": {
                outline: `2px solid ${theme.palette.primary.main}`,
                outlineOffset: 1,
              },
            }}
          >
            {percent}%
          </Box>
        </Tooltip>
        <Tooltip title="Zoom in" placement="bottom">
          <span>
            <IconButton
              aria-label="Zoom in"
              onClick={onZoomIn}
              disabled={atMax}
              sx={buttonSx}
            >
              <AddRoundedIcon />
            </IconButton>
          </span>
        </Tooltip>
        {divider}
        <Tooltip title="Fit the whole chart" placement="bottom">
          <IconButton
            aria-label="Fit the whole chart"
            onClick={onFitView}
            sx={buttonSx}
          >
            <FitScreenRoundedIcon />
          </IconButton>
        </Tooltip>
      </Box>
    </Panel>
  );
};

const LEGEND: Kind[] = ["task", "sequential", "parallel", "condition", "loop"];

/**
 * Legend in the canvas' top-left corner. It opens as a row of colored dots,
 * so it shows the kinds without covering the chart; picking one highlights
 * the steps of that kind and dims the rest.
 */
export const LegendPanel: React.FC<{
  activeKind: Kind | null;
  onToggleKind: (kind: Kind) => void;
}> = ({ activeKind, onToggleKind }) => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const [open, setOpen] = useState(false);
  return (
    <Panel
      position="top-left"
      style={{
        ...glass(dark),
        margin: 12,
        padding: open ? "10px 12px 12px" : "4px 8px",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        {!open && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 0.6 }}>
            {LEGEND.map((kind) => {
              const color = kindColor(kind, dark);
              const active = activeKind === kind;
              const dim = activeKind !== null && !active;
              return (
                <Tooltip key={kind} title={KIND_LABEL[kind]} arrow>
                  <Box
                    component="button"
                    type="button"
                    aria-label={`${KIND_LABEL[kind]} steps`}
                    aria-pressed={active}
                    onClick={() => onToggleKind(kind)}
                    sx={{
                      width: 14,
                      height: 14,
                      p: 0,
                      borderRadius: "50%",
                      cursor: "pointer",
                      bgcolor: color,
                      opacity: dim ? 0.3 : 1,
                      border: `1.5px solid ${active ? (dark ? "#e8eaed" : "#1f2937") : "transparent"}`,
                      transition: "opacity 120ms",
                    }}
                  />
                </Tooltip>
              );
            })}
          </Box>
        )}
        {open && <PanelTitle>Legend</PanelTitle>}
        <IconButton
          size="small"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Collapse legend" : "Expand legend"}
          sx={{ p: 0.25, ml: open ? "auto" : 0.25 }}
        >
          {open ? (
            <ExpandLessIcon fontSize="small" />
          ) : (
            <ExpandMoreIcon fontSize="small" />
          )}
        </IconButton>
      </Box>
      {open && (
        <Box sx={{ display: "flex", flexDirection: "column", gap: 0.25, mt: 0.75 }}>
          {LEGEND.map((kind) => {
            const color = kindColor(kind, dark);
            const active = activeKind === kind;
            const dim = activeKind !== null && !active;
            return (
              <Box
                key={kind}
                component="button"
                type="button"
                aria-pressed={active}
                onClick={() => onToggleKind(kind)}
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  px: 0.75,
                  py: 0.5,
                  border: 0,
                  borderRadius: "7px",
                  cursor: "pointer",
                  textAlign: "left",
                  bgcolor: active ? alpha(color, dark ? 0.22 : 0.12) : "transparent",
                  opacity: dim ? 0.55 : 1,
                  transition: "background 120ms, opacity 120ms",
                  "&:hover": { bgcolor: alpha(color, dark ? 0.16 : 0.08) },
                }}
              >
                <Box
                  sx={{
                    width: 22,
                    height: 22,
                    borderRadius: "6px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    bgcolor: alpha(color, dark ? 0.2 : 0.12),
                    color,
                  }}
                >
                  <KindIcon kind={kind} size={14} />
                </Box>
                <Typography
                  sx={{ fontSize: 12.5, fontWeight: active ? 700 : 500 }}
                  color="text.primary"
                >
                  {KIND_LABEL[kind]}
                </Typography>
              </Box>
            );
          })}
        </Box>
      )}
    </Panel>
  );
};

/** Collapsible formula card in the canvas' bottom-left corner. */
export const PerformanceModelPanel: React.FC<{ algorithm: IAlgorithm }> = ({
  algorithm,
}) => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const [open, setOpen] = useState(true);
  if (!algorithm.performance_model) return null;
  return (
    <Panel
      position="bottom-left"
      style={{
        ...glass(dark),
        margin: 10,
        padding: open ? "6px 10px 10px 12px" : "4px 6px 4px 12px",
        // Leaves room for the minimap on the same edge.
        maxWidth: "min(460px, calc(100% - 230px))",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1,
        }}
      >
        <PanelTitle>Performance model</PanelTitle>
        <IconButton
          size="small"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Collapse" : "Expand"}
          sx={{ p: 0.25 }}
        >
          {open ? (
            <ExpandMoreIcon fontSize="small" />
          ) : (
            <ExpandLessIcon fontSize="small" />
          )}
        </IconButton>
      </Box>
      {open && (
        <Box
          sx={{
            mt: 0.6,
            borderRadius: "8px",
            px: 1.25,
            py: 0.75,
            bgcolor: dark ? "rgba(255,255,255,0.05)" : "rgba(16,24,40,0.04)",
            overflowX: "auto",
            "& p": { m: 0 },
            "& .katex": { fontSize: "0.95rem" },
          }}
        >
          <ReactMarkdown
            remarkPlugins={[remarkMath]}
            rehypePlugins={[rehypeKatex]}
          >
            {`$${algorithm.performance_model}$`}
          </ReactMarkdown>
        </Box>
      )}
    </Panel>
  );
};

/** Minimap in the bottom-right corner, colored by activity kind. */
export const FlowMiniMap: React.FC = () => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  const nodeColor = (node: FlowNode) => {
    const kind = node.data?.kind ?? "task";
    if (node.type === "frame") return alpha(kindColor(kind, dark), 0.18);
    if (node.type === "terminal") return dark ? "#5c6673" : "#b8c0c9";
    if (node.type === "merge" || node.type === "add") return "transparent";
    return alpha(kindColor(kind, dark), 0.75);
  };
  // No backdrop blur here: the minimap is an SVG and must clip to its corners.
  return (
    <MiniMap<FlowNode>
      position="bottom-right"
      pannable
      zoomable
      nodeColor={nodeColor}
      nodeStrokeWidth={0}
      nodeBorderRadius={6}
      bgColor={dark ? "#1e2228" : "#ffffff"}
      maskColor={dark ? "rgba(21, 24, 28, 0.65)" : "rgba(226, 231, 237, 0.7)"}
      style={{
        margin: 12,
        width: 200,
        height: 134,
        overflow: "hidden",
        borderRadius: 10,
        border: `1px solid ${dark ? "#343a44" : "#e3e7ec"}`,
        boxShadow: glass(dark).boxShadow,
      }}
    />
  );
};

const ADD_KINDS: Kind[] = [
  "task",
  "condition",
  "loop",
  "parallel",
  "sequential",
];

/** Kind picker opened by any "+" on the chart. */
export const KindMenu: React.FC<{
  anchor: HTMLElement | null;
  onPick: (kind: Kind) => void;
  onClose: () => void;
}> = ({ anchor, onPick, onClose }) => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  return (
    <Menu
      anchorEl={anchor}
      open={!!anchor}
      onClose={onClose}
      anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      transformOrigin={{ vertical: "top", horizontal: "center" }}
    >
      {ADD_KINDS.map((kind) => (
        <MenuItem key={kind} onClick={() => onPick(kind)} dense>
          <ListItemIcon sx={{ color: kindColor(kind, dark) }}>
            <KindIcon kind={kind} size={18} />
          </ListItemIcon>
          <ListItemText>{KIND_LABEL[kind]}</ListItemText>
        </MenuItem>
      ))}
    </Menu>
  );
};

export type PartOption = { id: string; title: string };

interface StepPanelProps {
  step: IActivity;
  kind: Kind;
  parts: PartOption[];
  onPatch: (patch: StepPatch) => void;
  onDelete: () => void;
  onClose: () => void;
}

const Field: React.FC<{
  label: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, hint, children }) => (
  <Box sx={{ display: "flex", flexDirection: "column", gap: 0.6 }}>
    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{label}</Typography>
    {children}
    {hint && (
      <Typography sx={{ fontSize: 11.5, color: "text.secondary" }}>
        {hint}
      </Typography>
    )}
  </Box>
);

/** Properties panel docked on the canvas' right edge for the selected step. */
export const StepPanel: React.FC<StepPanelProps> = ({
  step,
  kind,
  parts,
  onPatch,
  onDelete,
  onClose,
}) => {
  const s = useSurface();
  const expression =
    kind === "loop"
      ? conditionText(step.loop_condition ?? step.condition)
      : conditionText(step.condition);
  const [name, setName] = useState(step.name ?? "");
  const [expr, setExpr] = useState(expression ?? "");
  // Re-seed the fields when another step is selected or the step is updated elsewhere.
  useEffect(() => {
    setName(step.name ?? "");
    setExpr(expression ?? "");
  }, [step, expression]);

  const commitName = () => {
    if (name.trim() !== (step.name ?? "").trim()) onPatch({ name });
  };
  const commitExpr = () => {
    if (expr.trim() !== (expression ?? "").trim()) onPatch({ condition: expr });
  };
  const onEnter = (commit: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      commit();
      (e.target as HTMLElement).blur();
    }
  };
  const part = parts.find((p) => p.id === step.partId) ?? null;

  return (
    <Box
      className="nopan nowheel"
      sx={{
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        width: PANEL_WIDTH,
        zIndex: 6,
        display: "flex",
        flexDirection: "column",
        bgcolor: s.dark ? "#1b1f25" : "#ffffff",
        borderLeft: `1px solid ${s.dark ? "#343a44" : "#e3e7ec"}`,
        boxShadow: s.dark
          ? "-8px 0 24px rgba(0,0,0,0.35)"
          : "-8px 0 24px rgba(16,24,40,0.08)",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          px: 2,
          py: 1.5,
          borderBottom: `1px solid ${s.dark ? "#2a2f36" : "#eceff3"}`,
        }}
      >
        <KindTile kind={kind} size={28} />
        <Typography sx={{ fontSize: 15, fontWeight: 700, flex: 1 }}>
          {KIND_LABEL[kind]}
        </Typography>
        <Tooltip title="Delete step">
          <IconButton size="small" color="error" onClick={onDelete}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <IconButton size="small" onClick={onClose} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>

      <Box
        sx={{
          flex: 1,
          overflowY: "auto",
          px: 2,
          py: 2,
          display: "flex",
          flexDirection: "column",
          gap: 2.5,
        }}
      >
        {kind === "task" && parts.length > 0 && (
          <Field label="Part" hint="Picking a part names the step after it.">
            <Autocomplete
              size="small"
              options={parts}
              value={part}
              getOptionLabel={(o) => o.title}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              onChange={(_, value) =>
                onPatch(
                  value
                    ? { partId: value.id, name: value.title }
                    : { partId: null },
                )
              }
              renderInput={(params) => (
                <TextField {...params} placeholder="Choose a part" />
              )}
            />
          </Field>
        )}
        <Field label="Name">
          <TextField
            size="small"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={onEnter(commitName)}
            placeholder={`${KIND_LABEL[kind]} name`}
          />
        </Field>
        {(kind === "condition" || kind === "loop") && (
          <Field
            label={kind === "loop" ? "Loop while" : "Condition"}
            hint={
              kind === "loop"
                ? "The steps inside repeat while this expression is true."
                : "Takes the If branch when this expression is true, else the Else branch."
            }
          >
            <TextField
              size="small"
              value={expr}
              onChange={(e) => setExpr(e.target.value)}
              onBlur={commitExpr}
              onKeyDown={onEnter(commitExpr)}
              placeholder={
                kind === "loop" ? "RemainingRows > 0" : "SoilLevel <= 3"
              }
              inputProps={{ style: { fontFamily: "monospace", fontSize: 13 } }}
              error={!expr.trim()}
            />
          </Field>
        )}
        {kind === "parallel" && (
          <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
            Branches under this fork run at the same time. Use the “+” row on
            the chart to add a branch.
          </Typography>
        )}
        {kind === "sequential" && (
          <Typography sx={{ fontSize: 12, color: "text.secondary" }}>
            Steps inside run one after another. Use the “+” inside the frame to
            add a step.
          </Typography>
        )}
        <Field label="Step id" hint="Referenced by the performance model.">
          <Typography sx={{ fontFamily: "monospace", fontSize: 13 }}>
            {step.id}
          </Typography>
        </Field>
      </Box>
    </Box>
  );
};
