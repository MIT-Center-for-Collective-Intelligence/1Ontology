import React, { useEffect, useRef, useState } from "react";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import ExpandMoreRoundedIcon from "@mui/icons-material/ExpandMoreRounded";
import {
  Box,
  CircularProgress,
  FormControl,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Typography,
} from "@mui/material";
import { Post } from "@components/lib/utils/Post";
import { SearchBox } from "../SearchBox/SearchBox";
import { SCROLL_BAR_STYLE } from "@components/lib/CONSTANTS";
import { rememberProposalIds } from "@components/lib/utils/ontology.helpers";
import { PROPOSALS_SAVED } from "./ReviewModeContext";
import { useProposalsChanged } from "./useProposalsChanged";

/** How long a clicked row waits to be opened before it stops showing so. */
const OPENING_MS = 20_000;

/** The group for proposals whose skill has no SkillsMP type. */
const OTHER_TYPE = "Other";

/**
 * The sidebar's list of the agent skills with proposals: each skill's
 * proposal is a target of its own. One click opens it as a temporary node
 * in this UI. Drawn like the review's own lists.
 */
export type ReviewTargetRow = {
  id: string;
  title: string;
  /** Where the activity is proposed, when it is not in the ontology yet. */
  parentTitle?: string;
  proposals: number;
  pending: number;
  /** The skill's type from SkillsMP; rows without one are grouped under "Other". */
  skillType?: string;
};

type Props = {
  appName: string;
  /** The node whose review is open, if any; its row is marked. */
  currentId?: string | null;
  onOpen: (id: string) => void;
  dark: boolean;
};

const ProposalList = ({ appName, currentId, onOpen, dark }: Props) => {
  const [rows, setRows] = useState<ReviewTargetRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  // The row just clicked: marked at once, while its page is still read, so
  // the click shows. It gives way once the page shows a node, or after a
  // while if it never does.
  const [opening, setOpening] = useState<string | null>(null);
  useEffect(() => setOpening(null), [currentId]);
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => setOpening(null), OPENING_MS);
    return () => clearTimeout(timer);
  }, [opening]);
  const selectedId = opening ?? currentId;
  // The node page's search box, over the listed titles.
  const [query, setQuery] = useState("");
  // The skill type picked in the dropdown: "all", or one type's name.
  const [skillType, setSkillType] = useState("all");
  // Reads the list again; set by the effect below for the app shown.
  const reload = useRef<() => void>(() => {});
  // New proposals, and decisions made elsewhere, show without a refresh.
  useProposalsChanged(appName, () => reload.current());
  useEffect(() => {
    let cancelled = false;
    let turn = 0;
    const load = async () => {
      const mine = ++turn;
      const last = () => !cancelled && mine === turn;
      try {
        const res = await Post<{ nodes: ReviewTargetRow[] }>(
          "/review/proposals",
          { action: "targets", appName },
        );
        if (!last()) return;
        // Opening one of these goes straight to its proposal.
        rememberProposalIds(
          appName,
          (res.nodes || []).map((r) => r.id),
        );
        setRows(res.nodes || []);
        setFailed(false);
      } catch (e) {
        console.error("proposal list", e);
        if (!last()) return;
        // a list already on screen stays
        setRows((prev) => prev ?? []);
        setFailed(true);
      }
    };
    setRows(null);
    setFailed(false);
    reload.current = load;
    load();
    // A review was saved: the counts are read again.
    window.addEventListener(PROPOSALS_SAVED, load);
    return () => {
      cancelled = true;
      reload.current = () => {};
      window.removeEventListener(PROPOSALS_SAVED, load);
    };
  }, [appName]);

  // The review's own colours: its card, lines and step 2's picked row.
  const c = {
    card: dark ? "#1b1b1c" : "#fff",
    edge: dark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.14)",
    line: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)",
    itemText: dark ? "#b9b9b4" : "rgba(0,0,0,0.7)",
    itemHover: dark ? "#222" : "#f3f4f6",
    picked: dark ? "#46301e" : "#fbe9d7",
    pickedLine: dark ? "#b0733f" : "#e0a26b",
    muted: dark ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.55)",
    // The outline's skill colour.
    skill: dark ? "#b69cff" : "#7c3aed",
    // The skill type filter: a soft tinted field with an orange picked row.
    field: dark ? "rgba(255, 255, 255, 0.045)" : "#f8fafc",
    fieldHover: dark ? "rgba(255, 255, 255, 0.075)" : "#f1f5f9",
    fieldEdge: dark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.12)",
    fieldEdgeHover: dark
      ? "rgba(255, 255, 255, 0.24)"
      : "rgba(15, 23, 42, 0.24)",
    value: dark ? "#f3f3f0" : "#1e293b",
    menu: dark ? "#232326" : "#ffffff",
    menuBorder: dark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.1)",
    menuText: dark ? "#e7e7e3" : "#1f2937",
    menuHover: dark ? "rgba(255, 255, 255, 0.07)" : "#f1f5f9",
    pickedRow: "#b84f08",
    pickedRowHover: "#c2560a",
    accent: dark ? "#ffa45c" : "#c2500a",
    focusRing: dark ? "#90caf9" : "#1976d2",
  };
  const filterItemSx = {
    gap: "12px",
    justifyContent: "space-between",
    minHeight: 36,
    px: "12px",
    py: "7px",
    borderRadius: "10px",
    fontSize: 14,
    fontWeight: 400,
    lineHeight: "20px",
    color: c.menuText,
    transition: "background-color 120ms ease, color 120ms ease",
    "&:hover": { bgcolor: c.menuHover },
    "&.Mui-focusVisible": {
      bgcolor: c.menuHover,
      outline: "2px solid",
      outlineColor: c.focusRing,
      outlineOffset: "-2px",
    },
    "&.Mui-selected, &.Mui-selected:hover, &.Mui-selected.Mui-focusVisible": {
      bgcolor: c.pickedRow,
      color: "#ffffff",
      fontWeight: 600,
    },
    "&.Mui-selected:hover": { bgcolor: c.pickedRowHover },
  };
  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
  const q = query.trim().toLowerCase();
  const groupOf = (r: ReviewTargetRow) => r.skillType?.trim() || OTHER_TYPE;
  // Every type present in the list, alphabetically, with "Other" last.
  const types = [...new Set((rows ?? []).map(groupOf))].sort((a, b) =>
    a === OTHER_TYPE ? 1 : b === OTHER_TYPE ? -1 : a.localeCompare(b),
  );
  const shown = rows?.filter(
    (r) =>
      (skillType === "all" || groupOf(r) === skillType) &&
      (!q || r.title.toLowerCase().includes(q)),
  );
  // Shown rows by type; one section per type when "all" is picked.
  const sections = types
    .map((type) => ({
      type,
      rows: (shown ?? []).filter((r) => groupOf(r) === type),
    }))
    .filter((section) => section.rows.length > 0);
  return (
    <Paper
      elevation={0}
      data-testid="proposal-list"
      sx={{
        mx: "11px",
        mb: "11px",
        borderRadius: "12px",
        overflow: "hidden",
        border: `1px solid ${c.edge}`,
        bgcolor: c.card,
        // Fit the sidebar's height: the heading and search stay put and
        // the list below them scrolls.
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          px: "16px",
          py: "12px",
          borderBottom: `1px solid ${c.line}`,
          flexShrink: 0,
        }}
      >
        <Typography sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1.4 }}>
          Skills with proposals
        </Typography>
      </Box>
      {!!rows?.length && (
        <Box
          sx={{
            px: "4px",
            pt: "4px",
            borderBottom: `1px solid ${c.line}`,
            flexShrink: 0,
          }}
        >
          <Box sx={{ mx: "12px", mb: "6px" }}>
            <FormControl fullWidth size="small">
              <Select
                id="proposal-type"
                value={skillType}
                onChange={(event) => setSkillType(String(event.target.value))}
                IconComponent={ExpandMoreRoundedIcon}
                SelectDisplayProps={{ "aria-label": "Skill type" }}
                renderValue={(selected) => {
                  const current = String(selected);
                  return (
                    <Box
                      component="span"
                      sx={{
                        display: "flex",
                        flexDirection: "column",
                        minWidth: 0,
                      }}
                    >
                      <Box
                        component="span"
                        sx={{
                          fontSize: 11,
                          fontWeight: 500,
                          lineHeight: "14px",
                          color: c.muted,
                        }}
                      >
                        Skill type
                      </Box>
                      <Box
                        component="span"
                        title={current === "all" ? "All types" : current}
                        sx={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontSize: 14,
                          fontWeight: 600,
                          lineHeight: "20px",
                          color: c.value,
                        }}
                      >
                        {current === "all" ? "All types" : current}
                      </Box>
                    </Box>
                  );
                }}
                sx={{
                  borderRadius: "12px",
                  backgroundColor: c.field,
                  transition:
                    "background-color 150ms ease, border-color 150ms ease",
                  "&:hover": { backgroundColor: c.fieldHover },
                  "&.Mui-focused": { backgroundColor: c.fieldHover },
                  "& .MuiSelect-select.MuiSelect-select": {
                    display: "flex",
                    alignItems: "center",
                    minHeight: "44px",
                    p: "6px 38px 6px 12px",
                    boxSizing: "border-box",
                  },
                  "& .MuiSelect-icon": {
                    right: "12px",
                    color: c.muted,
                    fontSize: 22,
                    transition: "transform 180ms ease, color 150ms ease",
                  },
                  "& .MuiSelect-iconOpen": {
                    transform: "rotate(180deg)",
                    color: c.value,
                  },
                  "& .MuiOutlinedInput-notchedOutline": {
                    border: `1px solid ${c.fieldEdge}`,
                    borderRadius: "12px",
                    transition: "border-color 150ms ease",
                  },
                  "&:hover .MuiOutlinedInput-notchedOutline": {
                    borderColor: c.fieldEdgeHover,
                  },
                  "&.Mui-focused .MuiOutlinedInput-notchedOutline": {
                    borderWidth: "1.5px",
                    borderColor: c.accent,
                  },
                }}
                MenuProps={{
                  marginThreshold: 0,
                  anchorOrigin: { vertical: "bottom", horizontal: "left" },
                  transformOrigin: { vertical: "top", horizontal: "left" },
                  slotProps: {
                    list: { sx: { p: "6px" } },
                    paper: {
                      sx: {
                        mt: "6px",
                        borderRadius: "14px",
                        border: `1px solid ${c.menuBorder}`,
                        backgroundColor: c.menu,
                        boxShadow: dark
                          ? "0 20px 48px rgba(0, 0, 0, 0.55)"
                          : "0 20px 48px rgba(15, 23, 42, 0.18)",
                      },
                    },
                  },
                }}
              >
                <MenuItem value="all" disableRipple sx={filterItemSx}>
                  All types
                  {skillType === "all" && (
                    <CheckRoundedIcon
                      aria-hidden
                      sx={{ flexShrink: 0, fontSize: 18 }}
                    />
                  )}
                </MenuItem>
                {types.map((type) => (
                  <MenuItem
                    key={type}
                    value={type}
                    disableRipple
                    sx={filterItemSx}
                  >
                    {type}
                    {skillType === type && (
                      <CheckRoundedIcon
                        aria-hidden
                        sx={{ flexShrink: 0, fontSize: 18 }}
                      />
                    )}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>
          <SearchBox
            setSearch={setQuery}
            search={query}
            label="Search skills with proposals..."
            sx={{
              "& .MuiOutlinedInput-root input": { fontSize: 14 },
              "& .MuiSvgIcon-root": { fontSize: 20 },
            }}
          />
        </Box>
      )}
      {rows === null ? (
        <LinearProgress />
      ) : rows.length === 0 || !shown?.length ? (
        <Typography
          sx={{
            fontSize: 13,
            lineHeight: 1.5,
            color: "text.secondary",
            p: "16px",
          }}
        >
          {failed
            ? "The proposals could not be loaded"
            : rows.length === 0
              ? "No proposals"
              : "No skill with proposals matches"}
        </Typography>
      ) : (
        <Box
          component="ul"
          aria-label="Skills with proposals"
          sx={{
            m: 0,
            p: "8px",
            listStyle: "none",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
            minHeight: 0,
            overflowY: "auto",
            ...SCROLL_BAR_STYLE,
          }}
        >
          {sections.map((section) => (
            <Box
              component="li"
              key={section.type}
              data-testid={`proposal-group-${section.type}`}
              sx={{ listStyle: "none", flexShrink: 0 }}
            >
              <Typography
                component="h3"
                sx={{
                  m: 0,
                  px: "14px",
                  pt: "8px",
                  pb: "4px",
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: c.muted,
                }}
              >
                {section.type}
              </Typography>
              <Box
                component="ul"
                aria-label={`${section.type} proposals`}
                sx={{
                  m: 0,
                  p: 0,
                  listStyle: "none",
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                }}
              >
                {section.rows.map((r) => {
                  const on = r.id === selectedId;
                  const loading = r.id === opening && r.id !== currentId;
                  return (
                    <Box component="li" key={r.id} sx={{ flexShrink: 0 }}>
                      <Box
                        component="button"
                        type="button"
                        aria-current={on ? "true" : undefined}
                        aria-busy={loading || undefined}
                        onClick={() => {
                          if (r.id !== currentId) setOpening(r.id);
                          onOpen(r.id);
                        }}
                        sx={{
                          display: "block",
                          width: "100%",
                          boxSizing: "border-box",
                          py: "10px",
                          px: "14px",
                          border: "1px solid",
                          borderColor: on ? c.pickedLine : "transparent",
                          borderRadius: "8px",
                          bgcolor: on ? c.picked : "transparent",
                          color: on
                            ? dark
                              ? "#fff"
                              : "text.primary"
                            : c.itemText,
                          fontFamily: "inherit",
                          textAlign: "left",
                          cursor: "pointer",
                          "&:hover": { bgcolor: on ? c.picked : c.itemHover },
                          "&:focus-visible": {
                            outline: "2px solid",
                            outlineColor: "primary.main",
                            outlineOffset: "1px",
                          },
                        }}
                      >
                        <Typography
                          component="span"
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            fontSize: 14,
                            fontWeight: on ? 600 : 400,
                            lineHeight: 1.4,
                            overflowWrap: "break-word",
                          }}
                        >
                          <Box component="span" sx={{ minWidth: 0 }}>
                            {r.title}
                          </Box>
                          {loading && (
                            <CircularProgress
                              size={12}
                              thickness={5}
                              aria-label="Opening"
                              sx={{ flexShrink: 0, color: c.pickedLine }}
                            />
                          )}
                        </Typography>
                        {r.parentTitle && (
                          <Typography
                            component="span"
                            sx={{
                              display: "block",
                              mt: "2px",
                              fontSize: 12,
                              lineHeight: 1.45,
                              color: c.muted,
                            }}
                          >
                            Placed under{" "}
                            <Box
                              component="span"
                              sx={{ color: c.skill, fontWeight: 500 }}
                            >
                              {r.parentTitle}
                            </Box>
                          </Typography>
                        )}
                        <Typography
                          component="span"
                          sx={{
                            display: "block",
                            mt: "2px",
                            fontSize: 12,
                            lineHeight: 1.45,
                            color: c.muted,
                          }}
                        >
                          {r.pending
                            ? `${plural(r.pending, "proposal", "proposals")} to review`
                            : `${plural(r.proposals, "proposal", "proposals")}, all reviewed`}
                        </Typography>
                      </Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Paper>
  );
};

export default ProposalList;
