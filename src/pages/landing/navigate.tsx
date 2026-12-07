import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box,
  Chip,
  CircularProgress,
  Grid,
  IconButton,
  InputAdornment,
  Skeleton,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  alpha,
  useTheme,
} from "@mui/material";
import {
  Search as SearchIcon,
  Close as CloseIcon,
  ErrorOutline as ErrorOutlineIcon,
  ExploreOutlined as CompassIcon,
  AccountTreeOutlined as GraphIcon,
  DonutLargeOutlined as SunburstIcon,
  AutoAwesomeOutlined as SparkIcon,
} from "@mui/icons-material";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query as firestoreQuery,
  where,
} from "firebase/firestore";
import NodeCompass, {
  compassONetKey,
} from "../../components/NodBody/NodeCompass";
import NodeGraph from "../../components/NodBody/NodeGraph";
import SunburstNav from "../../components/OntologyComponents/SunburstNav";
import { AiPanel } from "./_components/AiPanel";
import type { ICollection, INode, TreeData } from "../../types/INode";
import { NODES } from "../../lib/firestoreClient/collections";
import { Post } from "../../lib/utils/Post";
import FullPageLogoLoading from "../../components/layouts/FullPageLogoLoading";
import {
  batchGetNodesByIds,
  buildPathTreeWithSiblings,
  collectOutlineSiblingIds,
  collectSpecializationChildIds,
  mapTreeAtId,
  prepareNodesForOutline,
  replaceWithOneLevel,
  resolvePathIds,
} from "../../lib/utils/loadOutlineFromPathIds";
import { fetchSingleNode } from "../../lib/utils/ontology.helpers";

type ChromaResult = { id: string; title: string };

const INTER =
  '"Inter", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

type Rel = { id: string; title: string };

// Description lives either on `properties.description` (any-typed) or on
// `textValue.description` depending on the node. Normalize to a trimmed
// string, or empty when nothing usable exists.
const getDescription = (node: INode): string => {
  const p = node.properties as Record<string, unknown> | undefined;
  const fromProps = p?.description;
  if (typeof fromProps === "string" && fromProps.trim()) {
    return fromProps.trim();
  }
  const tv = node.textValue as Record<string, string> | undefined;
  const fromTv = tv?.description;
  if (typeof fromTv === "string" && fromTv.trim()) {
    return fromTv.trim();
  }
  return "";
};

// Rank: exact match > starts-with > contains.
const scoreMatch = (title: string, q: string): number => {
  const t = title.toLowerCase();
  if (t === q) return 3;
  if (t.startsWith(q)) return 2;
  if (t.includes(q)) return 1;
  return 0;
};

const countLinks = (cols: ICollection[] | undefined | null): number => {
  if (!Array.isArray(cols)) return 0;
  let n = 0;
  for (const c of cols) n += c?.nodes?.length ?? 0;
  return n;
};

// Format counts for the stats pill: < 10K uses thousands separator (e.g.
// "4,423"), >= 10K rounds to "NK+" (e.g. "18K+"), >= 1M to "N.MM+".
const formatStat = (n: number): string => {
  if (n < 10_000) return n.toLocaleString("en-US");
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K+`;
  return `${(n / 1_000_000).toFixed(1)}M+`;
};

// ──────────────────────────────────────────────────────────────
// Detail panel — relation chip group (right panel)
// ──────────────────────────────────────────────────────────────

const RelationGroup: React.FC<{
  label: string;
  color: string;
  items: Rel[];
  onSelect: (id: string) => void;
}> = ({ label, color, items, onSelect }) => {
  if (items.length === 0) return null;
  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          mb: 1,
        }}
      >
        <Box
          sx={{
            width: 6,
            height: 6,
            borderRadius: "50%",
            background: color,
          }}
        />
        <Typography
          sx={{
            fontSize: "0.68rem",
            fontWeight: 700,
            letterSpacing: "1px",
            textTransform: "uppercase",
            color: "text.secondary",
            fontFamily: INTER,
          }}
        >
          {label}
        </Typography>
        <Typography
          sx={{
            fontSize: "0.68rem",
            fontWeight: 600,
            color: "text.disabled",
            fontVariantNumeric: "tabular-nums",
            fontFamily: INTER,
          }}
        >
          · {items.length}
        </Typography>
      </Box>
      <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
        {items.map((item) => (
          <Chip
            key={item.id}
            label={item.title}
            size="small"
            onClick={() => onSelect(item.id)}
            sx={{
              bgcolor: alpha(color, 0.08),
              border: `1px solid ${alpha(color, 0.25)}`,
              color: "text.primary",
              fontSize: "0.75rem",
              fontFamily: INTER,
              height: 26,
              mb: 0.5,
              transition: "all 0.15s ease",
              "& .MuiChip-label": { px: 1.1 },
              "&:hover": {
                bgcolor: alpha(color, 0.16),
                borderColor: alpha(color, 0.5),
                color: color,
                transform: "translateY(-1px)",
              },
            }}
          />
        ))}
      </Stack>
    </Box>
  );
};

// ──────────────────────────────────────────────────────────────
// Main Navigate section
// ──────────────────────────────────────────────────────────────
//
// TODO(navigator-optimization): The navigator currently fetches each
// focused node on demand and caches them locally — this avoids the
// previous 50K-node eager load, but two things still want fixing:
//
//   1. Cache duplication. The platform (Ontology.tsx) maintains its own
//      `relatedNodes` map. This component re-fetches nodes the platform
//      may already have. The clean fix is to lift the cache up to
//      `[id].tsx` and share `relatedNodes` + a single `fetchNode`
//      between the two modes.
//
//   2. Stats pill + search-result descriptions. Both used to read from
//      the full in-memory ontology. Stats are now disabled (see below).
//      Search descriptions silently fall back to the chroma title when
//      the result isn't in the local cache. The proper fix is to have
//      `/searchChroma` return a description excerpt inline (it already
//      touches the document during retrieval), and to surface stats
//      from a server-side aggregate (a Cloud Function maintaining a
//      per-app stats doc, or an `/api/ontology-stats` endpoint).
//
// Both of these are pure optimizations; the navigator's correctness
// does not depend on them.

export const NavigateLandingSection = ({
  isDark,
  appName,
  initialNodeId,
  openRequest,
  onBackToPlatform,
  onFocusedTitleChange,
}: {
  isDark: boolean;
  appName: string;
  initialNodeId?: string | null;
  /** Bumped each time Open in Navigator is clicked, carrying the view to show. */
  openRequest?: { view: "compass" | "sunburst"; n: number };
  onBackToPlatform: () => void;
  // Reported up to the parent component, which owns the <title> tag.
  onFocusedTitleChange?: (title: string | null) => void;
}) => {
  const theme = useTheme();
  const accent = theme.palette.primary.main;

  // Sparse, demand-populated cache. Starts empty; entries arrive as the
  // user navigates. The compass and detail panel render the focused
  // node's chips from inline link titles, so satellite nodes don't need
  // to be in this cache for their labels to show — only the focused
  // node itself does.
  const [nodes, setNodes] = useState<{ [id: string]: INode }>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchReadOnly, setSearchReadOnly] = useState(true);
  const [view, setView] = useState<"compass" | "graph" | "sunburst">("compass");

  // Open in Navigator from the sunburst card should land on the sunburst.
  useEffect(() => {
    if (!openRequest?.n) return;
    setView(openRequest.view);
  }, [openRequest]);
  const [sidebarTab, setSidebarTab] = useState<"search" | "ai">("search");

  // Resolve the initial focused node with one targeted fetch — no full
  // ontology load. Order: caller-supplied `initialNodeId`, else the
  // app's root node.
  useEffect(() => {
    if (activeId) return;
    let cancelled = false;
    (async () => {
      try {
        const db = getFirestore();
        let resolved: INode | null = null;
        if (initialNodeId) {
          const snap = await getDoc(doc(collection(db, NODES), initialNodeId));
          if (cancelled) return;
          if (snap.exists()) {
            resolved = { id: snap.id, ...snap.data() } as INode;
          }
        }
        if (!resolved && !cancelled) {
          const rootSnap = await getDocs(
            firestoreQuery(
              collection(db, NODES),
              where("appName", "==", appName),
              where("deleted", "==", false),
              where("root", "==", true),
            ),
          );
          if (cancelled) return;
          const rootDoc = rootSnap.docs[0];
          if (rootDoc) {
            resolved = { id: rootDoc.id, ...rootDoc.data() } as INode;
          }
        }
        if (cancelled || !resolved) return;
        const node = resolved;
        setNodes((prev) =>
          prev[node.id] ? prev : { ...prev, [node.id]: node },
        );
        setActiveId(node.id);
      } catch (e) {
        if (!cancelled) {
          const msg =
            e instanceof Error
              ? e.message
              : "Failed to load the focused node from Firestore.";
          setLoadError(msg);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appName, initialNodeId, activeId]);

  // Mirror the focused node into the URL hash so the back-to-platform
  // callback can read it, refreshes preserve focus, and the link is
  // shareable. The `/navigate` suffix is the mode marker that [id].tsx
  // uses to decide which component to render.
  useEffect(() => {
    if (!activeId) return;
    if (typeof window === "undefined") return;
    const target = `#${activeId}/navigate`;
    if (window.location.hash !== target) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${target}`,
      );
    }
  }, [activeId]);

  // Report the focused node's title up to the parent
  useEffect(() => {
    if (!activeId) return;
    const title = nodes[activeId]?.title;
    if (title) onFocusedTitleChange?.(title);
  }, [activeId, nodes, onFocusedTitleChange]);

  // Re-seed activeId when the URL hash is updated externally — e.g. the
  // platform firing "Open in Navigator" again while the navigator is still
  // mounted. Internal clicks use `replaceState`, which doesn't fire
  // hashchange, so we won't loop on our own updates.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    const onHashChange = async () => {
      const h = window.location.hash.replace(/^#/, "");
      if (!h.endsWith("/navigate")) return;
      const id = h.slice(0, -"/navigate".length);
      if (!id || id === activeId) return;
      if (nodes[id]) {
        setActiveId(id);
        return;
      }
      try {
        const db = getFirestore();
        const snap = await getDoc(doc(collection(db, NODES), id));
        if (cancelled || !snap.exists()) return;
        const node = { id: snap.id, ...snap.data() } as INode;
        setNodes((prev) => (prev[id] ? prev : { ...prev, [id]: node }));
        setActiveId(id);
      } catch (e) {
        console.error("navigator hashchange fetch failed:", e);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [nodes, activeId]);

  // Navigate to a node. If it isn't cached locally, fetch it first and
  // only then swap the focused id — the previous view stays put during
  // the fetch (no jarring full-page loader between navigations).
  // The compass reads a satellite's O*NET flag from this cache, so the
  // focused node's direct links are fetched as soon as it changes. Their
  // titles come from the link entries; the fetch is only needed for flags.
  useEffect(() => {
    const focused = activeId ? nodes[activeId] : null;
    if (!focused) return;
    const ids = new Set<string>();
    const collect = (cols?: ICollection[] | null) => {
      for (const c of cols ?? []) {
        for (const n of c?.nodes ?? []) if (n?.id) ids.add(n.id);
      }
    };
    collect(focused.generalizations);
    collect(focused.specializations);
    collect(focused.properties?.isPartOf as ICollection[] | undefined);
    collect(focused.properties?.parts as ICollection[] | undefined);
    const missing = [...ids].filter((id) => !nodes[id]).slice(0, 40);
    if (!missing.length) return;
    let cancelled = false;
    const db = getFirestore();
    Promise.allSettled(
      missing.map(async (id) => {
        const snap = await getDoc(doc(collection(db, NODES), id));
        return snap.exists()
          ? ({ id: snap.id, ...snap.data() } as INode)
          : null;
      }),
    ).then((results) => {
      if (cancelled) return;
      const loaded: { [id: string]: INode } = {};
      for (const r of results)
        if (r.status === "fulfilled" && r.value) loaded[r.value.id] = r.value;
      if (Object.keys(loaded).length)
        setNodes((prev) => ({ ...loaded, ...prev }));
    });
    return () => {
      cancelled = true;
    };
    // `nodes` is intentionally not a dependency: this runs once per focused
    // node, not on every cache write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const navigateToNode = useCallback(
    async (id: string) => {
      if (!id) return;
      if (nodes[id]) {
        setActiveId(id);
        return;
      }
      try {
        const db = getFirestore();
        const snap = await getDoc(doc(collection(db, NODES), id));
        if (!snap.exists()) return;
        const node = { id: snap.id, ...snap.data() } as INode;
        setNodes((prev) => (prev[id] ? prev : { ...prev, [id]: node }));
        setActiveId(id);
      } catch (e) {
        console.error("navigator navigateToNode fetch failed:", e);
      }
    },
    [nodes],
  );

  // Graph view: hierarchy from root → focused, with all siblings at each level.
  const [hierarchyTree, setHierarchyTree] = useState<TreeData[] | null>(null);

  useEffect(() => {
    if (!activeId) return;
    const focused = nodes[activeId];
    if (!focused) return;
    let cancelled = false;
    setHierarchyTree(null);
    (async () => {
      try {
        const db = getFirestore();
        const { pathIds } = await resolvePathIds(focused, (id) =>
          fetchSingleNode(db, id, appName),
        );
        if (cancelled) return;
        const byId = await batchGetNodesByIds(db, pathIds, appName);
        if (cancelled) return;
        if (!byId[focused.id]) byId[focused.id] = focused;
        const childIds = pathIds.flatMap((id, index) =>
          byId[id]
            ? collectOutlineSiblingIds(byId[id], pathIds[index + 1])
            : [],
        );
        const childrenById = await batchGetNodesByIds(db, childIds, appName);
        if (cancelled) return;
        const outlineNodes = prepareNodesForOutline(
          { ...byId, ...childrenById },
          pathIds,
        );
        const tree = buildPathTreeWithSiblings(
          pathIds,
          outlineNodes,
          outlineNodes,
          focused.id,
        );
        setHierarchyTree(tree);
      } catch (e) {
        console.error("navigator hierarchy-build failed:", e);
        // Fall back to an empty tree so the graph view doesn't hang on
        // the spinner forever.
        if (!cancelled) setHierarchyTree([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId, nodes, appName]);

  const expandGraphNode = useCallback(
    async (treeId: string, nodeId: string) => {
      const db = getFirestore();
      const full = await fetchSingleNode(db, nodeId, appName);
      if (!full) return;
      const childIds = collectSpecializationChildIds(full);
      const childDocs = await batchGetNodesByIds(db, childIds, appName);
      const merged: Record<string, INode> = {
        ...childDocs,
        [full.id]: full,
      };
      setHierarchyTree((prev) =>
        prev ? replaceWithOneLevel(prev, treeId, full, merged) : prev,
      );
    },
    [appName],
  );

  const collapseGraphNode = useCallback((treeId: string) => {
    setHierarchyTree((prev) => {
      if (!prev) return prev;
      return mapTreeAtId(prev, treeId, (n) => ({
        ...n,
        children: [],
        outlineLoadChildren: true,
        hasUnresolvedChildren: true,
      }));
    });
  }, []);

  // Chroma-backed search — fires only on Enter or Search-icon click. The
  // ranked id+title list returned by /searchChroma is paired with the
  // already-loaded `nodes` map to render description previews where
  // available.
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [searchResults, setSearchResults] = useState<ChromaResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runSearch = useCallback(async () => {
    const q = query.trim();
    if (!q || searchLoading) return;
    setSubmittedQuery(q);
    setSearchLoading(true);
    setSearchError(null);
    try {
      const response = await Post<{ results?: ChromaResult[] }>(
        "/searchChroma",
        {
          query: q,
          skillsFuture: true,
          appName,
          resultsNum: 100,
        },
      );
      setSearchResults(response?.results ?? []);
    } catch (e) {
      console.error("searchChroma error:", e);
      setSearchResults([]);
      setSearchError("Search failed. Please try again.");
    } finally {
      setSearchLoading(false);
    }
  }, [query, searchLoading, appName]);

  const clearSearch = useCallback(() => {
    setQuery("");
    setSubmittedQuery("");
    setSearchResults([]);
    setSearchError(null);
  }, []);

  // Reset to the empty state when the input is cleared by hand so a stale
  // result list doesn't linger after the user erases their query.
  useEffect(() => {
    if (query.trim() === "") {
      setSubmittedQuery("");
      setSearchResults([]);
      setSearchError(null);
    }
  }, [query]);

  // Header stats — disabled while the navigator is in the on-demand
  // fetching mode (see top-of-file TODO). Computing processes /
  // relationships / depth requires the whole ontology in memory, which
  // is exactly what we removed. The pill renders only when this is
  // non-null, so leaving it null hides the pill cleanly.
  // (The `as` cast preserves the wider type so the existing
  // `{stats && (...)}` JSX block still typechecks.)
  const stats = null as {
    processes: number;
    relationships: number;
    depth: number;
  } | null;

  // Loading / error states
  if (loadError) {
    return (
      <Box
        sx={{
          height: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: 2,
          px: 3,
          bgcolor: "background.default",
        }}
      >
        <ErrorOutlineIcon sx={{ fontSize: 40, color: "error.main" }} />
        <Typography
          sx={{ fontFamily: INTER, fontWeight: 600, fontSize: "1.05rem" }}
        >
          {"Couldn't load the ontology"}
        </Typography>
        <Typography
          sx={{
            fontFamily: INTER,
            fontSize: "0.85rem",
            color: "text.secondary",
            maxWidth: 480,
            textAlign: "center",
          }}
        >
          {loadError}
        </Typography>
      </Box>
    );
  }

  // Loader appears only when we genuinely have nothing to render — i.e.
  // the focused node hasn't been resolved yet, or its full doc isn't in
  // the local cache. Mid-navigation re-fetches don't trigger this; the
  // previous focused view stays visible until the next one is ready.
  if (!activeId || !nodes[activeId]) {
    return <FullPageLogoLoading />;
  }

  const activeNode = nodes[activeId];
  const description = getDescription(activeNode);
  // The compass re-renders when this changes, so a satellite fetched after
  // the focused node still gets its orange O*NET text.
  const compassKey = compassONetKey(activeNode, nodes);

  const axisColors = {
    generalizations: isDark ? "#bc8cff" : "#8250df",
    specializations: accent,
    parts: theme.palette.success.main,
    isPartOf: theme.palette.warning.main,
  };

  // Resolve relation title from the link itself first, then fall back to the
  // node map — chips should never show raw ids.
  const relationsOf = (cols: ICollection[] | undefined): Rel[] =>
    (cols ?? [])
      .flatMap((c) => c?.nodes ?? [])
      .filter((n) => !!n?.id)
      .map((n) => {
        const linkTitle = n.title?.trim();
        const fromMap = nodes[n.id]?.title?.trim();
        return {
          id: n.id,
          title: linkTitle || fromMap || n.id,
        };
      });

  const generalizations = relationsOf(activeNode.generalizations);
  const specializations = relationsOf(activeNode.specializations);
  const parts = relationsOf(
    activeNode.properties?.parts as ICollection[] | undefined,
  );
  const isPartOf = relationsOf(
    activeNode.properties?.isPartOf as ICollection[] | undefined,
  );

  // Modern dividers: very low-contrast 1px line derived from text color rather
  // than MUI's default `divider` token, which reads as stark white in dark mode.
  const softDivider = (t: typeof theme) =>
    alpha(t.palette.text.primary, t.palette.mode === "dark" ? 0.06 : 0.07);
  const panelTint = (t: typeof theme) =>
    t.palette.mode === "dark"
      ? alpha(t.palette.text.primary, 0.015)
      : alpha(t.palette.text.primary, 0.02);

  return (
    <Box
      sx={{
        height: "100vh",
        bgcolor: "background.default",
        overflow: "hidden",
      }}
    >
      <Grid container sx={{ height: "100%", flexWrap: { md: "nowrap" } }}>
        {/* Left: search + AI tab */}
        <Grid
          size={{ xs: 12, md: 3 }}
          sx={{
            borderRight: { xs: 0, md: `1px solid` },
            borderBottom: { xs: `1px solid`, md: 0 },
            borderColor: (t) => `${softDivider(t)} !important`,
            bgcolor: panelTint,
            height: "100%",
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
          }}
        >
          {/* Segmented tab switcher — glass pill, matches the compass/graph toggle */}
          <Box sx={{ px: 1.5, pt: 1.5, pb: 0.5 }}>
            <Box
              sx={{
                display: "flex",
                gap: 0.25,
                p: 0.35,
                borderRadius: 999,
                bgcolor: (t) => alpha(t.palette.text.primary, 0.04),
                border: (t) =>
                  `1px solid ${alpha(t.palette.text.primary, 0.05)}`,
                backdropFilter: "blur(8px)",
              }}
            >
              {(
                [
                  { id: "search", label: "Search", Icon: SearchIcon },
                  { id: "ai", label: "Ask AI", Icon: SparkIcon },
                ] as const
              ).map(({ id, label, Icon }) => {
                const isActive = sidebarTab === id;
                return (
                  <Box
                    key={id}
                    component="button"
                    type="button"
                    onClick={() => setSidebarTab(id)}
                    sx={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 0.55,
                      px: 1,
                      py: 0.7,
                      borderRadius: 999,
                      border: "none",
                      background: isActive
                        ? (t) => alpha(t.palette.primary.main, 0.16)
                        : "transparent",
                      cursor: "pointer",
                      color: isActive ? "primary.main" : "text.secondary",
                      fontFamily: INTER,
                      fontSize: "0.78rem",
                      fontWeight: isActive ? 600 : 500,
                      letterSpacing: 0.2,
                      boxShadow: isActive
                        ? (t) =>
                            t.palette.mode === "dark"
                              ? `0 1px 2px rgba(0,0,0,0.25), inset 0 0 0 1px ${alpha(t.palette.primary.main, 0.28)}`
                              : `0 1px 2px rgba(0,0,0,0.04), inset 0 0 0 1px ${alpha(t.palette.primary.main, 0.22)}`
                        : "none",
                      transition: "all 0.18s ease",
                      "&:hover": {
                        background: isActive
                          ? (t) => alpha(t.palette.primary.main, 0.22)
                          : (t) => alpha(t.palette.text.primary, 0.05),
                        color: isActive ? "primary.main" : "text.primary",
                      },
                    }}
                  >
                    <Icon sx={{ fontSize: 15 }} />
                    {label}
                  </Box>
                );
              })}
            </Box>
          </Box>

          {/* Both panels stay mounted so switching tabs preserves state
              (chat history, scroll position, in-flight request). */}
          <Box
            sx={{
              display: sidebarTab === "search" ? "flex" : "none",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
            }}
          >
            <Box sx={{ p: 2.5, pb: 1.5 }}>
              <TextField
                fullWidth
                size="small"
                type="search"
                name="activity-search"
                placeholder="Search activities…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (searchError) setSearchError(null);
                }}
                onFocus={() => {
                  if (searchReadOnly) setSearchReadOnly(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void runSearch();
                  } else if (e.key === "Escape") {
                    clearSearch();
                  }
                }}
                autoComplete="off"
                slotProps={{
                  htmlInput: {
                    name: "activity-search",
                    autoComplete: "new-password",
                    readOnly: searchReadOnly,
                    inputMode: "search",
                  },
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon
                          sx={{ color: "text.secondary", fontSize: 18 }}
                        />
                      </InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end" sx={{ ml: 0 }}>
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 0.25,
                            width: query.trim() ? "auto" : 0,
                            minWidth: 0,
                            overflow: "hidden",
                            transition: "width 0.15s ease",
                          }}
                        >
                          <IconButton
                            size="small"
                            onClick={() => void runSearch()}
                            disabled={!query.trim() || searchLoading}
                            aria-label="Search"
                            sx={{
                              width: 26,
                              height: 26,
                              color: accent,
                              bgcolor: alpha(accent, 0.12),
                              transition: "background-color 0.15s ease",
                              "&:hover": {
                                bgcolor: alpha(accent, 0.2),
                              },
                              "&.Mui-disabled": {
                                color: "text.disabled",
                                bgcolor: (t) =>
                                  alpha(t.palette.text.primary, 0.05),
                              },
                            }}
                          >
                            {searchLoading ? (
                              <CircularProgress
                                size={12}
                                thickness={5}
                                sx={{ color: "inherit" }}
                              />
                            ) : (
                              <SearchIcon sx={{ fontSize: 14 }} />
                            )}
                          </IconButton>
                          <IconButton
                            size="small"
                            onClick={clearSearch}
                            disabled={!query.trim()}
                            aria-label="Clear search"
                            sx={{
                              width: 26,
                              height: 26,
                              color: "text.secondary",
                              "&:hover": {
                                color: "error.main",
                                bgcolor: (t) =>
                                  t.palette.mode === "dark"
                                    ? alpha(t.palette.error.main, 0.14)
                                    : alpha(t.palette.error.main, 0.08),
                              },
                            }}
                          >
                            <CloseIcon sx={{ fontSize: 14 }} />
                          </IconButton>
                        </Box>
                      </InputAdornment>
                    ),
                  },
                }}
                sx={{
                  "& .MuiOutlinedInput-root": {
                    borderRadius: 999,
                    bgcolor: (t) => alpha(t.palette.text.primary, 0.04),
                    fontFamily: INTER,
                    "& fieldset": {
                      borderColor: (t) => alpha(t.palette.text.primary, 0.08),
                    },
                    "&:hover fieldset": {
                      borderColor: (t) => alpha(t.palette.text.primary, 0.16),
                    },
                    "&.Mui-focused fieldset": {
                      borderColor: (t) => alpha(t.palette.primary.main, 0.6),
                    },
                  },
                }}
              />
            </Box>
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                maxHeight: { xs: 320, md: "none" },
                overflowY: "auto",
                px: 1.5,
                pb: 2,
                "&::-webkit-scrollbar": { width: 6 },
                "&::-webkit-scrollbar-thumb": {
                  background: alpha(theme.palette.text.primary, 0.14),
                  borderRadius: 3,
                },
              }}
            >
              {query.trim() === "" ? (
                <Box
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    textAlign: "center",
                    gap: 0.75,
                    mt: 4,
                    px: 2,
                    color: "text.secondary",
                  }}
                >
                  <SearchIcon sx={{ fontSize: 22, opacity: 0.5 }} />
                  <Typography
                    sx={{
                      fontSize: "0.8rem",
                      fontFamily: INTER,
                      fontWeight: 500,
                      color: "text.secondary",
                    }}
                  >
                    Search any activity
                  </Typography>
                  <Typography
                    sx={{
                      fontSize: "0.72rem",
                      fontFamily: INTER,
                      color: "text.disabled",
                      lineHeight: 1.5,
                    }}
                  >
                    Type a keyword and press Enter to search the ontology.
                  </Typography>
                </Box>
              ) : searchLoading ? (
                <Stack spacing={0.75} sx={{ mt: 1 }}>
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Skeleton
                      key={i}
                      variant="rounded"
                      height={48}
                      sx={{
                        borderRadius: 1.5,
                        bgcolor: (t) => alpha(t.palette.text.primary, 0.06),
                      }}
                    />
                  ))}
                </Stack>
              ) : searchError ? (
                <Typography
                  sx={{
                    mt: 3,
                    textAlign: "center",
                    fontSize: "0.8rem",
                    fontFamily: INTER,
                    color: "error.main",
                  }}
                >
                  {searchError}
                </Typography>
              ) : query.trim() !== submittedQuery ? (
                <Typography
                  sx={{
                    mt: 3,
                    textAlign: "center",
                    fontSize: "0.78rem",
                    fontFamily: INTER,
                    color: "text.disabled",
                    lineHeight: 1.5,
                  }}
                >
                  Press <strong>Enter</strong> or click the search button to
                  find &ldquo;{query.trim()}&rdquo;.
                </Typography>
              ) : searchResults.length === 0 ? (
                <Typography
                  sx={{
                    mt: 3,
                    textAlign: "center",
                    fontSize: "0.8rem",
                    fontFamily: INTER,
                    color: "text.disabled",
                  }}
                >
                  No activities match &ldquo;{submittedQuery}&rdquo;.
                </Typography>
              ) : (
                <Stack spacing={0.5}>
                  {searchResults.map((r) => {
                    const isActive = r.id === activeId;
                    // Chroma payload is {id, title}; pair with the locally
                    // loaded node map to surface a description preview when
                    // available, else fall back to the chroma title only.
                    const fullNode = nodes[r.id];
                    const title = fullNode?.title ?? r.title;
                    const desc = fullNode ? getDescription(fullNode) : "";
                    return (
                      <Box
                        key={r.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => navigateToNode(r.id)}
                        sx={{
                          p: 1.1,
                          borderRadius: 1.5,
                          cursor: "pointer",
                          background: isActive
                            ? alpha(accent, 0.12)
                            : "transparent",
                          border: `1px solid ${
                            isActive ? alpha(accent, 0.35) : "transparent"
                          }`,
                          transition:
                            "background 0.15s ease, border-color 0.15s ease",
                          "&:hover": {
                            background: isActive
                              ? alpha(accent, 0.16)
                              : alpha(theme.palette.text.primary, 0.04),
                          },
                        }}
                      >
                        <Typography
                          sx={{
                            fontSize: "0.82rem",
                            fontWeight: isActive ? 600 : 500,
                            color: isActive ? accent : "text.primary",
                            fontFamily: INTER,
                            lineHeight: 1.3,
                          }}
                        >
                          {title}
                        </Typography>
                        {desc && (
                          <Typography
                            sx={{
                              mt: 0.4,
                              fontSize: "0.72rem",
                              color: "text.secondary",
                              fontFamily: INTER,
                              lineHeight: 1.45,
                              display: "-webkit-box",
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: "vertical",
                              overflow: "hidden",
                            }}
                          >
                            {desc}
                          </Typography>
                        )}
                      </Box>
                    );
                  })}
                </Stack>
              )}
            </Box>
          </Box>

          <Box
            sx={{
              display: sidebarTab === "ai" ? "flex" : "none",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
            }}
          >
            <AiPanel appName={appName} navigateToNode={navigateToNode} />
          </Box>
        </Grid>

        {/* Center: compass / graph (toggle overlaid at top) */}
        <Grid
          size={{ xs: 12, md: 6 }}
          sx={{
            height: { xs: 520, md: "100%" },
            minHeight: 0,
            position: "relative",
            bgcolor: (t) => (t.palette.mode === "dark" ? "#0d1117" : "#fafbfc"),
          }}
        >
          {view === "compass" ? (
            <NodeCompass
              currentVisibleNode={activeNode}
              relatedNodes={nodes}
              onetKey={compassKey}
              navigateToNode={navigateToNode}
              borderless
            />
          ) : view === "graph" ? (
            <NodeGraph
              hierarchyTree={hierarchyTree}
              focusedId={activeId}
              onExpandNode={expandGraphNode}
              onCollapseNode={collapseGraphNode}
              borderless
            />
          ) : (
            <Box sx={{ height: "100%", minHeight: 0, display: "flex" }}>
              <SunburstNav
                node={activeNode}
                appName={appName}
                onNavigate={navigateToNode}
                insetTop={52}
                zoomPlacement="bottom"
              />
            </Box>
          )}

          <Box
            component="button"
            type="button"
            onClick={onBackToPlatform}
            sx={{
              position: "absolute",
              top: 12,
              left: 12,
              zIndex: 12,
              display: "flex",
              alignItems: "center",
              gap: 0.55,
              height: 32,
              px: 1.25,
              borderRadius: 999,
              border: "none",
              cursor: "pointer",
              fontFamily: INTER,
              fontSize: "0.78rem",
              fontWeight: 500,
              letterSpacing: 0.2,
              color: "text.primary",
              background: (t) =>
                t.palette.mode === "dark"
                  ? "rgba(13,17,23,0.82)"
                  : "rgba(255,255,255,0.92)",
              backdropFilter: "blur(8px)",
              boxShadow: (t) =>
                t.palette.mode === "dark"
                  ? "0 6px 20px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)"
                  : "0 6px 20px rgba(0,0,0,0.10), 0 0 0 1px rgba(0,0,0,0.05)",
              transition: "background 0.18s ease, color 0.18s ease",
              "&:hover": {
                background: (t) => alpha(t.palette.primary.main, 0.12),
                color: (t) => t.palette.primary.main,
              },
              "& svg": { fontSize: 17 },
            }}
          >
            <Box
              component="span"
              sx={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {/* inline arrow-left glyph to avoid a new import */}
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 12H5" />
                <path d="M12 19l-7-7 7-7" />
              </svg>
            </Box>
            Back to Platform
          </Box>

          {/* View toggle — top-center, glass surface */}
          <Box
            sx={{
              position: "absolute",
              top: 12,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 12,
              borderRadius: 999,
              p: 0.4,
              background: (t) =>
                t.palette.mode === "dark"
                  ? "rgba(13,17,23,0.82)"
                  : "rgba(255,255,255,0.92)",
              backdropFilter: "blur(8px)",
              boxShadow: (t) =>
                t.palette.mode === "dark"
                  ? "0 6px 20px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.06)"
                  : "0 6px 20px rgba(0,0,0,0.10), 0 0 0 1px rgba(0,0,0,0.05)",
            }}
          >
            <ToggleButtonGroup
              value={view}
              exclusive
              size="small"
              onChange={(_, v) => {
                if (v) setView(v);
              }}
              sx={{
                "& .MuiToggleButton-root": {
                  border: "none",
                  borderRadius: "999px !important",
                  px: 1.6,
                  py: 0.4,
                  textTransform: "none",
                  fontFamily: INTER,
                  fontSize: "0.78rem",
                  fontWeight: 500,
                  letterSpacing: 0.2,
                  color: "text.secondary",
                  gap: 0.6,
                  transition: "all 0.15s ease",
                  "&:hover": {
                    bgcolor: (t) => alpha(t.palette.text.primary, 0.05),
                    color: "text.primary",
                  },
                  "&.Mui-selected": {
                    bgcolor: (t) => alpha(t.palette.primary.main, 0.16),
                    color: "primary.main",
                    fontWeight: 600,
                    "&:hover": {
                      bgcolor: (t) => alpha(t.palette.primary.main, 0.22),
                    },
                  },
                },
              }}
            >
              <ToggleButton value="compass" aria-label="Compass view">
                <CompassIcon sx={{ fontSize: 15 }} />
                Compass
              </ToggleButton>
              <ToggleButton value="graph" aria-label="Graph view">
                <GraphIcon sx={{ fontSize: 15 }} />
                Graph
              </ToggleButton>
              <ToggleButton value="sunburst" aria-label="Sunburst view">
                <SunburstIcon sx={{ fontSize: 15 }} />
                Sunburst
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {/* Stats pill — top-right, glass surface matching the view toggle.
              Horizontal pill on wide (xl+) screens; stacks vertically from
              md to lg so it doesn't crowd the compass/graph canvas. */}
          {stats && (
            <Box
              sx={{
                position: "absolute",
                top: 12,
                right: 12,
                zIndex: 12,
                display: { xs: "none", md: "flex" },
                flexDirection: { md: "column", xl: "row" },
                alignItems: { md: "stretch", xl: "center" },
                borderRadius: { md: "14px", xl: "999px" },
                background: (t) =>
                  t.palette.mode === "dark"
                    ? "rgba(24,30,38,0.92)"
                    : "rgba(255,255,255,0.96)",
                backdropFilter: "blur(10px)",
                border: (t) =>
                  `1px solid ${alpha(
                    t.palette.text.primary,
                    t.palette.mode === "dark" ? 0.1 : 0.07,
                  )}`,
                boxShadow: (t) =>
                  t.palette.mode === "dark"
                    ? "0 8px 24px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.04)"
                    : "0 4px 14px rgba(0,0,0,0.08)",
                pointerEvents: "none",
                userSelect: "none",
              }}
            >
              {[
                { value: formatStat(stats.processes), label: "Processes" },
                {
                  value: formatStat(stats.relationships),
                  label: "Relationships",
                },
                { value: String(stats.depth), label: "Levels" },
              ].map((s, i) => (
                <React.Fragment key={s.label}>
                  {i > 0 && (
                    <Box
                      sx={{
                        alignSelf: "stretch",
                        bgcolor: (t) => alpha(t.palette.text.primary, 0.08),
                        width: { md: "auto", xl: "1px" },
                        height: { md: "1px", xl: "auto" },
                        my: { md: 0, xl: 0.9 },
                        mx: { md: 1.2, xl: 0 },
                      }}
                    />
                  )}
                  <Box
                    sx={{
                      px: 1.6,
                      py: 0.75,
                      display: "flex",
                      alignItems: "baseline",
                      gap: 0.55,
                    }}
                  >
                    <Typography
                      sx={{
                        fontSize: "0.88rem",
                        fontWeight: 600,
                        color: "text.primary",
                        fontFamily: INTER,
                        fontVariantNumeric: "tabular-nums",
                        letterSpacing: "-0.01em",
                        lineHeight: 1,
                      }}
                    >
                      {s.value}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: "0.72rem",
                        fontWeight: 500,
                        color: "text.secondary",
                        fontFamily: INTER,
                        lineHeight: 1,
                      }}
                    >
                      {s.label}
                    </Typography>
                  </Box>
                </React.Fragment>
              ))}
            </Box>
          )}
        </Grid>

        {/* Right: detail */}
        <Grid
          size={{ xs: 12, md: 3 }}
          sx={{
            borderLeft: { xs: 0, md: `1px solid` },
            borderTop: { xs: `1px solid`, md: 0 },
            borderColor: (t) => `${softDivider(t)} !important`,
            p: 3,
            bgcolor: panelTint,
            overflowY: "auto",
            height: { md: "100%" },
            "&::-webkit-scrollbar": { width: 6 },
            "&::-webkit-scrollbar-thumb": {
              background: (t) => alpha(t.palette.text.primary, 0.14),
              borderRadius: 3,
            },
          }}
        >
          <Typography
            sx={{
              fontSize: "0.68rem",
              fontWeight: 700,
              letterSpacing: "1px",
              textTransform: "uppercase",
              color: "text.secondary",
              mb: 1,
              fontFamily: INTER,
            }}
          >
            Selected Activity
          </Typography>
          <Typography
            variant="h5"
            sx={{
              fontWeight: 600,
              mb: description ? 2 : 3,
              fontFamily: INTER,
              letterSpacing: "-0.01em",
              lineHeight: 1.2,
            }}
          >
            {activeNode.title}
          </Typography>
          {description && (
            <Box
              sx={{
                p: 1.5,
                mb: 3,
                bgcolor: (t) => alpha(t.palette.text.primary, 0.025),
                border: (t) =>
                  `1px solid ${alpha(t.palette.text.primary, 0.05)}`,
                borderRadius: 2,
                borderLeft: `3px solid ${accent}`,
              }}
            >
              <Typography
                sx={{
                  fontSize: "0.82rem",
                  color: "text.secondary",
                  lineHeight: 1.55,
                  fontFamily: INTER,
                }}
              >
                {description}
              </Typography>
            </Box>
          )}
          <Stack spacing={2.5}>
            <RelationGroup
              label="Generalizations"
              color={axisColors.generalizations}
              items={generalizations}
              onSelect={navigateToNode}
            />
            <RelationGroup
              label="Specializations"
              color={axisColors.specializations}
              items={specializations}
              onSelect={navigateToNode}
            />
            <RelationGroup
              label="Parts"
              color={axisColors.parts}
              items={parts}
              onSelect={navigateToNode}
            />
            <RelationGroup
              label="Is Part Of"
              color={axisColors.isPartOf}
              items={isPartOf}
              onSelect={navigateToNode}
            />
            {generalizations.length === 0 &&
              specializations.length === 0 &&
              parts.length === 0 &&
              isPartOf.length === 0 && (
                <Typography
                  sx={{
                    fontSize: "0.8rem",
                    color: "text.disabled",
                    fontStyle: "italic",
                    fontFamily: INTER,
                  }}
                >
                  No relationships documented.
                </Typography>
              )}
          </Stack>
        </Grid>
      </Grid>
    </Box>
  );
};

export default NavigateLandingSection;
