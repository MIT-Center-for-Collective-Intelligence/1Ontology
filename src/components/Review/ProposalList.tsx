import React, { useEffect, useRef, useState } from "react";
import {
  Box,
  CircularProgress,
  LinearProgress,
  Paper,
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
  };
  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
  const q = query.trim().toLowerCase();
  const shown = rows?.filter(
    (r) => !q || r.title.toLowerCase().includes(q),
  );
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
          {shown.map((r) => {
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
                    color: on ? (dark ? "#fff" : "text.primary") : c.itemText,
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
      )}
    </Paper>
  );
};

export default ProposalList;
