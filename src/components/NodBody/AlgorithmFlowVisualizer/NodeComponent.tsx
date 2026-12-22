import React from "react";
import { Handle, NodeProps, NodeTypes, Position } from "@xyflow/react";
import { Box, Tooltip, Typography, alpha, useTheme } from "@mui/material";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import FormatListNumberedIcon from "@mui/icons-material/FormatListNumbered";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import AltRouteIcon from "@mui/icons-material/AltRoute";
import LoopIcon from "@mui/icons-material/Loop";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import StopIcon from "@mui/icons-material/Stop";
import AddIcon from "@mui/icons-material/Add";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import { FlowNode, Kind, branchColor, kindColor } from "./FlowGenerator";
import { useFlowEdit } from "./editContext";

type Props = NodeProps<FlowNode>;

/** Icon per activity kind, shared by node tiles, the legend and the panel. */
export const KindIcon: React.FC<{ kind: Kind; size?: number }> = ({
  kind,
  size = 18,
}) => {
  const sx = { fontSize: size };
  switch (kind) {
    case "sequential":
      return <FormatListNumberedIcon sx={sx} />;
    case "parallel":
      return <CallSplitIcon sx={sx} />;
    case "condition":
      return <AltRouteIcon sx={sx} />;
    case "loop":
      return <LoopIcon sx={sx} />;
    default:
      return <TaskAltIcon sx={sx} />;
  }
};

export const KIND_LABEL: Record<Kind, string> = {
  task: "Task",
  sequential: "Sequence",
  parallel: "Parallel",
  condition: "Condition",
  loop: "Loop",
};

/**
 * Edges are drawn from precomputed points, but React Flow still needs one
 * target and one source handle per node to render an edge at all.
 */
const Ports: React.FC = () => {
  const hidden = {
    opacity: 0,
    width: 1,
    height: 1,
    border: 0,
    minWidth: 0,
    minHeight: 0,
    pointerEvents: "none" as const,
  };
  return (
    <>
      <Handle
        type="target"
        position={Position.Top}
        style={hidden}
        isConnectable={false}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        style={hidden}
        isConnectable={false}
      />
    </>
  );
};

export const useSurface = () => {
  const theme = useTheme();
  const dark = theme.palette.mode === "dark";
  return {
    dark,
    card: {
      bgcolor: dark ? "#23272e" : "#ffffff",
      border: `1px solid ${dark ? "#343a44" : "#e3e7ec"}`,
      boxShadow: dark
        ? "0 1px 2px rgba(0,0,0,0.5), 0 6px 16px rgba(0,0,0,0.35)"
        : "0 1px 2px rgba(16,24,40,0.06), 0 6px 16px rgba(16,24,40,0.06)",
    },
    title: dark ? "#e8eaed" : "#1f2937",
    muted: dark ? "#9aa3ad" : "#6b7280",
  };
};

const ellipsis = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap" as const,
};

/** Underlines are pointless on wrapped titles; clamp instead of ellipsizing. */
const clamp = (lines: number) => ({
  display: "-webkit-box",
  WebkitLineClamp: lines,
  WebkitBoxOrient: "vertical" as const,
  overflow: "hidden",
  whiteSpace: "normal" as const,
  overflowWrap: "anywhere" as const,
});

/** "Needs setup" marker for steps missing a name or an expression (edit mode). */
const SetupChip: React.FC = () => {
  const s = useSurface();
  const color = s.dark ? "#f6a5a5" : "#b42318";
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.4,
        px: 0.7,
        height: 16,
        borderRadius: 999,
        fontSize: 10,
        fontWeight: 600,
        color,
        bgcolor: alpha(color, s.dark ? 0.16 : 0.1),
      }}
    >
      <ErrorOutlineIcon sx={{ fontSize: 11 }} />
      Needs setup
    </Box>
  );
};

/** Colored icon tile shared by cards, frame chips and the panel header. */
export const KindTile: React.FC<{ kind: Kind; size?: number }> = ({
  kind,
  size = 34,
}) => {
  const s = useSurface();
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flex: "0 0 auto",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: `${Math.round(size * 0.27)}px`,
        bgcolor: kindColor(kind, s.dark),
        color: "#fff",
      }}
    >
      <KindIcon kind={kind} size={Math.round(size * 0.53)} />
    </Box>
  );
};

/** The step's number on the flow, so a reader can follow the order. */
const StepBadge: React.FC<{ index?: number }> = ({ index }) => {
  const s = useSurface();
  if (!index) return null;
  return (
    <Box
      sx={{
        position: "absolute",
        top: -8,
        left: -8,
        zIndex: 2,
        minWidth: 18,
        height: 18,
        px: "4px",
        borderRadius: 999,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: 9.5,
        fontWeight: 700,
        fontFamily: "monospace",
        color: s.muted,
        bgcolor: s.dark ? "#1d2229" : "#ffffff",
        border: `1px solid ${s.dark ? "#3a414b" : "#dde3e9"}`,
        boxShadow: "0 1px 2px rgba(0,0,0,0.18)",
      }}
    >
      {index}
    </Box>
  );
};

/** The performance model's step id; only while editing. */
const IdChip: React.FC<{ id?: string }> = ({ id }) => {
  const s = useSurface();
  if (!id) return null;
  return (
    <Typography
      sx={{
        flex: "0 0 auto",
        fontSize: 10,
        fontFamily: "monospace",
        lineHeight: "16px",
        px: 0.6,
        borderRadius: "5px",
        color: s.muted,
        bgcolor: s.dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)",
        maxWidth: 72,
        ...ellipsis,
      }}
    >
      {id}
    </Typography>
  );
};

const cardSx = (
  s: ReturnType<typeof useSurface>,
  color: string,
  selected?: boolean,
) => ({
  ...s.card,
  // Kind color on the card itself: tinted surface, colored border, solid tile.
  bgcolor: s.dark ? alpha(color, 0.16) : alpha(color, 0.08),
  border: `1px solid ${alpha(color, s.dark ? 0.6 : 0.45)}`,
  ...(selected && {
    boxShadow: `0 0 0 2.5px ${color}, ${s.card.boxShadow}`,
  }),
  width: "100%",
  height: "100%",
  position: "relative" as const,
  borderRadius: "12px",
});

/** Title + subtitle column used by cards and frame chips. */
const Caption: React.FC<{
  title?: string;
  subtitle?: React.ReactNode;
  subtitleTip?: string;
  needsSetup?: boolean;
  lines?: number;
}> = ({ title, subtitle, subtitleTip, needsSetup, lines = 1 }) => {
  const s = useSurface();
  return (
    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Tooltip title={title ?? ""} placement="top" arrow>
        <Typography
          sx={{
            fontSize: 13,
            fontWeight: 600,
            lineHeight: 1.24,
            color: s.title,
            ...clamp(lines),
          }}
        >
          {title || "Untitled"}
        </Typography>
      </Tooltip>
      {needsSetup ? (
        <Box sx={{ mt: 0.3 }}>
          <SetupChip />
        </Box>
      ) : subtitle ? (
        <Tooltip title={subtitleTip ?? ""} placement="bottom" arrow>
          <Typography
            component="div"
            sx={{
              fontSize: 10.5,
              lineHeight: 1.3,
              mt: 0.25,
              color: s.muted,
              ...ellipsis,
            }}
          >
            {subtitle}
          </Typography>
        </Tooltip>
      ) : null}
    </Box>
  );
};

const Code: React.FC<{ children: string }> = ({ children }) => (
  <Box
    component="span"
    sx={{
      fontFamily: "monospace",
      fontSize: 10.5,
      px: "4px",
      py: "1px",
      borderRadius: "4px",
      background: "rgba(127,127,127,0.12)",
    }}
  >
    {children}
  </Box>
);

export const TaskNode: React.FC<Props> = ({ data, selected }) => {
  const s = useSurface();
  const { editing } = useFlowEdit();
  const color = kindColor(data.kind, s.dark);
  return (
    <Box
      sx={{
        ...cardSx(s, color, selected),
        display: "flex",
        alignItems: "center",
        gap: 1.25,
        px: 1.5,
      }}
    >
      <Ports />
      {!editing && <StepBadge index={data.stepIndex} />}
      <KindTile kind={data.kind} />
      <Caption
        title={data.label}
        subtitle={editing ? KIND_LABEL[data.kind] : undefined}
        lines={editing ? 1 : 2}
        needsSetup={data.needsSetup}
      />
      {editing && <IdChip id={data.activityId} />}
    </Box>
  );
};

/** Condition card: header row plus colored "If" / "Else" branches below it. */
export const DecisionNode: React.FC<Props> = ({ data, selected }) => {
  const s = useSurface();
  const { editing } = useFlowEdit();
  const color = kindColor("condition", s.dark);
  const ifColor = branchColor("if", s.dark);
  const elseColor = branchColor("else", s.dark);
  const tab = (label: string, tabColor: string, side: "if" | "else") => (
    <Box
      sx={{
        flex: 1,
        height: 30,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 0.6,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: 0.3,
        color: tabColor,
        bgcolor: alpha(tabColor, s.dark ? 0.1 : 0.06),
        ...(side === "if" && {
          borderRight: `1px solid ${alpha(color, s.dark ? 0.3 : 0.22)}`,
        }),
      }}
    >
      <Box
        sx={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          bgcolor: tabColor,
        }}
      />
      {label}
    </Box>
  );
  return (
    <Box sx={{ ...cardSx(s, color, selected), overflow: "hidden" }}>
      <Ports />
      {!editing && <StepBadge index={data.stepIndex} />}
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1.25,
          px: 1.5,
          height: 72,
        }}
      >
        <KindTile kind="condition" />
        <Caption
          title={data.label}
          subtitle={data.condition ? <Code>{data.condition}</Code> : "Condition"}
          subtitleTip={data.condition}
          lines={1}
          needsSetup={data.needsSetup}
        />
        {editing && <IdChip id={data.activityId} />}
      </Box>
      <Box
        sx={{
          display: "flex",
          borderTop: `1px solid ${alpha(color, s.dark ? 0.3 : 0.22)}`,
        }}
      >
        {tab("If", ifColor, "if")}
        {tab("Else", elseColor, "else")}
      </Box>
    </Box>
  );
};

/**
 * Loop body or named sequence: a tinted region whose header chip sits on the
 * region's top border, so it costs the flow no extra height.
 */
export const FrameNode: React.FC<Props> = ({ data, selected }) => {
  const s = useSurface();
  const { editing } = useFlowEdit();
  const color = kindColor(data.kind, s.dark);
  const loop = data.kind === "loop";
  const title = data.label || KIND_LABEL[data.kind];
  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        position: "relative",
        borderRadius: "16px",
        border: `${selected ? 2 : 1.5}px ${loop ? "dashed" : "solid"} ${alpha(color, selected ? 1 : s.dark ? 0.55 : 0.45)}`,
        bgcolor: alpha(color, s.dark ? 0.07 : 0.045),
      }}
    >
      <Box
        sx={{
          position: "absolute",
          top: -13,
          left: 12,
          display: "flex",
          alignItems: "center",
          gap: 0.7,
          maxWidth: "calc(100% - 24px)",
          height: 26,
          px: 0.9,
          borderRadius: "8px",
          bgcolor: s.dark ? "#1a1f25" : "#ffffff",
          border: `1px solid ${alpha(color, s.dark ? 0.5 : 0.4)}`,
          boxShadow: s.card.boxShadow,
        }}
      >
        {!editing && data.stepIndex && (
          <Typography
            sx={{
              fontSize: 9.5,
              fontWeight: 700,
              fontFamily: "monospace",
              color: s.muted,
            }}
          >
            {data.stepIndex}
          </Typography>
        )}
        <Box sx={{ display: "flex", color }}>
          <KindIcon kind={data.kind} size={14} />
        </Box>
        <Tooltip title={title} placement="top" arrow>
          <Typography
            sx={{
              fontSize: 12,
              fontWeight: 600,
              lineHeight: 1.2,
              color,
              ...ellipsis,
            }}
          >
            {title}
          </Typography>
        </Tooltip>
        {loop && data.condition && (
          <Tooltip
            title={`Repeats while ${data.condition}`}
            placement="top"
            arrow
          >
            <Typography
              sx={{
                fontSize: 10.5,
                fontFamily: "monospace",
                color: s.muted,
                ...ellipsis,
              }}
            >
              while {data.condition}
            </Typography>
          </Tooltip>
        )}
        {data.needsSetup && <SetupChip />}
      </Box>
    </Box>
  );
};

/** Fork/join bar for parallel branches; the fork carries the group name. */
export const BarNode: React.FC<Props> = ({ data }) => {
  const s = useSurface();
  const color = kindColor("parallel", s.dark);
  return (
    <Box sx={{ width: "100%", height: "100%", position: "relative" }}>
      <Ports />
      <Box
        sx={{
          width: "100%",
          height: "100%",
          borderRadius: 999,
          bgcolor: alpha(color, s.dark ? 0.8 : 0.7),
        }}
      />
      {data.label && (
        <Tooltip title={data.label} placement="top" arrow>
          <Box
            sx={{
              position: "absolute",
              bottom: "100%",
              left: "50%",
              transform: "translateX(-50%)",
              mb: "4px",
              display: "flex",
              alignItems: "center",
              gap: 0.6,
              px: 1,
              height: 20,
              borderRadius: 999,
              bgcolor: s.dark ? "#23272e" : "#fff",
              border: `1px solid ${alpha(color, 0.45)}`,
              color,
              maxWidth: "min(100%, 360px)",
              boxShadow: s.card.boxShadow,
            }}
          >
            <KindIcon kind="parallel" size={13} />
            <Typography sx={{ fontSize: 11, fontWeight: 600, ...ellipsis }}>
              {data.label}
            </Typography>
          </Box>
        </Tooltip>
      )}
    </Box>
  );
};

/** Invisible junction where condition branches rejoin. */
export const MergeNode: React.FC<Props> = () => (
  <Box sx={{ width: "100%", height: "100%" }}>
    <Ports />
  </Box>
);

export const TerminalNode: React.FC<Props> = ({ data }) => {
  const s = useSurface();
  const end = data.variant === "end";
  const color = end ? branchColor("else", s.dark) : branchColor("if", s.dark);
  return (
    <Box
      sx={{
        ...s.card,
        width: "100%",
        height: "100%",
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 0.6,
        borderRadius: 999,
        border: `1px solid ${alpha(color, s.dark ? 0.5 : 0.4)}`,
        bgcolor: alpha(color, s.dark ? 0.12 : 0.06),
        color: s.title,
      }}
    >
      <Ports />
      {end ? (
        <StopIcon sx={{ fontSize: 14, color }} />
      ) : (
        <PlayArrowIcon sx={{ fontSize: 15, color }} />
      )}
      <Typography sx={{ fontSize: 11.5, fontWeight: 700, letterSpacing: 0.3 }}>
        {data.label}
      </Typography>
    </Box>
  );
};

/** "+" at the end of a chain (edit mode); opens the kind menu. */
export const AddNode: React.FC<Props> = ({ data }) => {
  const s = useSurface();
  const { onInsert } = useFlowEdit();
  return (
    <Box
      component="button"
      type="button"
      className="nopan"
      aria-label="Add step"
      onClick={(e: React.MouseEvent<HTMLElement>) =>
        data.insert && onInsert(data.insert, e.currentTarget)
      }
      sx={{
        width: "100%",
        height: "100%",
        position: "relative",
        p: 0,
        borderRadius: "50%",
        border: `1px solid ${s.dark ? "#4b5563" : "#c8cfd6"}`,
        bgcolor: s.dark ? "#23272e" : "#fff",
        color: s.dark ? "#c9d1d9" : "#4b5563",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        boxShadow: s.card.boxShadow,
        "&:hover": { borderColor: "primary.main", color: "primary.main" },
      }}
    >
      <Ports />
      <AddIcon sx={{ fontSize: 18 }} />
    </Box>
  );
};

/** Shown where a container has no steps (view mode). */
export const PlaceholderNode: React.FC<Props> = ({ data }) => {
  const s = useSurface();
  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: "10px",
        border: `1px dashed ${s.dark ? "#4b5563" : "#c8cfd6"}`,
        color: s.muted,
        fontSize: 11.5,
      }}
    >
      <Ports />
      {data.label}
    </Box>
  );
};

export const nodeTypes: NodeTypes = {
  task: TaskNode,
  decision: DecisionNode,
  frame: FrameNode,
  bar: BarNode,
  merge: MergeNode,
  terminal: TerminalNode,
  add: AddNode,
  placeholder: PlaceholderNode,
};
