import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  Button,
  Chip,
  Collapse,
  Link,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import StarIcon from "@mui/icons-material/Star";
import { ReactFlowProvider } from "@xyflow/react";
import { IAlgorithm } from "@components/types/INode";
import { User } from "@components/types/IAuth";
import {
  AlgorithmProposal,
  ProposalFlag,
  ProposalOutcome,
  ProposalStep,
} from "@components/types/IProposal";
import { Post } from "@components/lib/utils/Post";
import { algorithmToProposal } from "@components/lib/review/algorithmBridge";
import {
  SkillProposal,
  catalogName,
  confidenceText,
  currentFlow,
  generatedFlow,
  safeHttpUrl,
  sameFlow,
  skillLabel,
  textList,
  unlinkedSteps,
} from "@components/lib/review/skillFlowchart";
import { changeOf, unsavedIn } from "@components/lib/review/unsaved";
import AlgorithmFlowVisualizer from "../NodBody/AlgorithmFlowVisualizer";
import { PartOption } from "../NodBody/AlgorithmFlowVisualizer/FlowUIComponents";
import RejectPanel from "./RejectPanel";
import SaveBar from "./SaveBar";
import { proposalsSaved } from "./ReviewModeContext";
import { OUTCOME_LABEL, T, plural, reviewStyles } from "./reviewStyles";

/**
 * The flowcharts generated from AI skills on one node: each with where it
 * comes from and why it is there, to accept, edit or reject on its own. They
 * are kept apart from the node's family review, with their own unsaved
 * changes; a decision is recorded on the proposal and nothing else is
 * written. Mounted per node, with the proposals as loaded.
 */
type Props = {
  proposals: SkillProposal[];
  appName: string;
  user: User;
  dark: boolean;
  /** The activities a step of the flow can be linked to. */
  partOptionsFor: (ownId: string, ownSteps: ProposalStep[]) => PartOption[];
  /** The activity a flowchart is for, when that is not the node on screen:
   * one the skill proposes under it, maybe new to the ontology. */
  activityOf?: (p: SkillProposal) => { title: string; isNew: boolean } | null;
};

type Decision = Partial<NonNullable<AlgorithmProposal["decision"]>>;

const SkillFlowcharts = ({
  proposals,
  appName,
  user,
  dark,
  partOptionsFor,
  activityOf,
}: Props) => {
  const { line, cardSx } = reviewStyles(dark);
  // As on screen, and as stored: a decision changes the first only, until
  // it is saved.
  const [docs, setDocs] = useState(proposals);
  const [stored, setStored] = useState(proposals);
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  const [tab, setTab] = useState(proposals[0].id);

  const unsaved = useMemo(
    () => unsavedIn(docs, stored, docs[0].nodeId),
    [docs, stored],
  );
  const dirty = unsaved.count > 0;

  const patch = (
    id: string,
    status: ProposalOutcome,
    decision: AlgorithmProposal["decision"],
  ) =>
    setDocs((prev) =>
      prev.map((d) => (d.id === id ? { ...d, status, decision } : d)),
    );
  const decide = (id: string, outcome: ProposalOutcome, extra: Decision = {}) =>
    patch(id, outcome, {
      ...extra,
      outcome,
      ...(extra.doesNotBelong ? { under: null } : {}),
      by: user?.uname,
      at: new Date(),
    });
  const undecide = (id: string) => patch(id, "pending", null);

  const save = async () => {
    if (!dirty || state === "saving") return;
    const sent = docs;
    setState("saving");
    try {
      await Post("/review/proposals", {
        action: "save",
        appName,
        changes: unsaved.list.map(changeOf),
      });
      setStored(sent);
      setState("idle");
      proposalsSaved();
    } catch (e) {
      console.error(e);
      setState("error");
    }
  };
  const discard = () => {
    setDocs(stored);
    setState("idle");
  };

  // Ctrl or Cmd with S saves these first, and only these: the page's own
  // shortcut would also accept the family's flow on its last step. Nothing
  // unsaved here leaves the keys to the page.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    if (!dirty) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      saveRef.current();
    };
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("beforeunload", ask);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("beforeunload", ask);
    };
  }, [dirty]);

  const pending = docs.filter((d) => d.status === "pending").length;
  // A tab by the skill's title; skills that share one are told apart by
  // their catalog names.
  const tabLabel = (d: SkillProposal) => {
    const label = skillLabel(d);
    const name = catalogName(d);
    const shared = docs.some((o) => o.id !== d.id && skillLabel(o) === label);
    return shared && name && name !== label ? `${label} (${name})` : label;
  };
  return (
    <Paper
      component="section"
      elevation={0}
      aria-label="AI-skill flowcharts"
      data-testid="skill-flowcharts"
      // clipped without scrolling, so the bar inside can stick to the page
      sx={{ ...cardSx, overflow: "clip", mb: "24px" }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "baseline",
          flexWrap: "wrap",
          gap: "8px",
          px: 3,
          py: 2,
          borderBottom: `1px solid ${line}`,
        }}
      >
        <Typography component="h3" sx={T.title}>
          {docs.length > 1 ? "AI-skill flowcharts" : "AI-skill flowchart"}
        </Typography>
        <Typography
          component="span"
          sx={{ ...T.small, color: "text.secondary" }}
        >
          {pending
            ? `${pending} to review`
            : docs.length > 1
              ? "all reviewed"
              : "reviewed"}
        </Typography>
      </Box>
      {docs.length > 1 && (
        <Tabs
          value={tab}
          onChange={(_, id: string) => setTab(id)}
          variant="scrollable"
          scrollButtons="auto"
          aria-label="Skills"
          sx={{ px: 2, borderBottom: `1px solid ${line}` }}
        >
          {docs.map((d) => (
            <Tab
              key={d.id}
              value={d.id}
              id={`skill-tab-${d.id}`}
              aria-controls={`skill-panel-${d.id}`}
              sx={{ ...T.text, textTransform: "none" }}
              label={
                d.status === "pending"
                  ? tabLabel(d)
                  : `${tabLabel(d)} · ${OUTCOME_LABEL[d.status]}`
              }
            />
          ))}
        </Tabs>
      )}
      {/* every flowchart stays mounted, so a draft or a half-written reason
          outlasts a look at another tab; only the open one is drawn */}
      {docs.map((d) => (
        <Box
          key={d.id}
          data-testid={`skill-${d.id}`}
          hidden={d.id !== tab}
          {...(docs.length > 1
            ? {
                role: "tabpanel",
                id: `skill-panel-${d.id}`,
                "aria-labelledby": `skill-tab-${d.id}`,
              }
            : {})}
          sx={{ p: 3 }}
        >
          <SkillCard
            p={d}
            shown={d.id === tab}
            dark={dark}
            partOptionsFor={partOptionsFor}
            activity={activityOf?.(d) ?? null}
            onDecide={(outcome, extra) => decide(d.id, outcome, extra)}
            onUndecide={() => undecide(d.id)}
          />
        </Box>
      ))}
      {dirty && (
        <SaveBar
          unsaved={unsaved.count}
          state={state}
          onSave={save}
          onDiscard={discard}
          dark={dark}
        />
      )}
    </Paper>
  );
};

/** One skill flowchart: its origin, its answer, its context and its flow. */
const SkillCard = ({
  p,
  shown,
  dark,
  partOptionsFor,
  activity,
  onDecide,
  onUndecide,
}: {
  p: SkillProposal;
  /** Whether its tab is open; a hidden canvas cannot measure itself. */
  shown: boolean;
  dark: boolean;
  partOptionsFor: Props["partOptionsFor"];
  activity: { title: string; isNew: boolean } | null;
  onDecide: (outcome: ProposalOutcome, extra?: Decision) => void;
  onUndecide: () => void;
}) => {
  const { line, colors, gh, faceSx, filledSx } = reviewStyles(dark);
  // The flow being edited; null while it is only looked at.
  const [draft, setDraft] = useState<IAlgorithm | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const s = p.skillFlowchart;
  const url = safeHttpUrl(s.sourceUrl);
  const author = textList(s.author)[0];
  // The skill is titled by its activity; its catalog name goes beside that
  // title when it differs, so the skill itself can still be told.
  const label = skillLabel(p);
  const shortName =
    catalogName(p) && catalogName(p) !== label ? catalogName(p) : undefined;
  const stars = Number.isFinite(s.stars) ? (s.stars as number) : null;
  const confidence = confidenceText(s.confidence);
  const under = textList(s.parent?.title)[0] ?? null;
  const rationale = textList(p.rationale);
  const source = textList(p.source);
  const profile = [
    { label: "Inputs", items: textList(s.profile?.inputs) },
    { label: "Outputs", items: textList(s.profile?.outputs) },
    { label: "Tools and skills", items: textList(s.profile?.toolsAndSkills) },
    { label: "Rules", items: textList(s.profile?.expectedBehaviors) },
  ].filter((x) => x.items.length);
  const flags = (Array.isArray(p.flags) ? p.flags : []).filter(
    (f: ProposalFlag) => textList(f?.t).length,
  );
  const flagColor = (k: ProposalFlag["k"]) =>
    k === "ok" || k === "warn" || k === "bad" ? colors[k] : "text.secondary";

  const flow = useMemo(() => currentFlow(p), [p]);
  const unlinked = unlinkedSteps(draft ?? flow).length;
  const pending = p.status === "pending";

  const saveDraft = () => {
    if (!draft) return;
    setDraft(null);
    // Judged on the whole tree: `steps` lists only the linked tasks, so it
    // cannot tell whether the flow was changed.
    if (sameFlow(draft, generatedFlow(p))) return onDecide("accepted");
    const { steps, kind } = algorithmToProposal(draft);
    onDecide("edited", { steps, kind, algorithm: draft });
  };

  return (
    <Stack gap="16px">
      <Box
        sx={{
          display: "flex",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <Box sx={{ flex: "1 1 280px", minWidth: 0 }}>
          <Box
            sx={{
              display: "flex",
              alignItems: "baseline",
              flexWrap: "wrap",
              columnGap: "12px",
              rowGap: "2px",
            }}
          >
            {url ? (
              <Link
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                underline="hover"
                sx={{
                  fontSize: 18,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  overflowWrap: "anywhere",
                }}
              >
                {label}
                <OpenInNewIcon
                  titleAccess="Opens in a new tab"
                  sx={{ ml: "6px", fontSize: 14 }}
                />
              </Link>
            ) : (
              <Typography
                component="span"
                sx={{
                  fontSize: 18,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  overflowWrap: "anywhere",
                }}
              >
                {label}
              </Typography>
            )}
            {(shortName || author) && (
              <Typography
                component="span"
                sx={{ ...T.text, color: "text.secondary" }}
              >
                {[shortName, author && `by ${author}`]
                  .filter(Boolean)
                  .join(" ")}
              </Typography>
            )}
            {stars !== null && (
              <Typography
                component="span"
                aria-label={plural(stars, "star", "stars")}
                sx={{
                  ...T.text,
                  color: "text.secondary",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "3px",
                }}
              >
                <StarIcon aria-hidden sx={{ fontSize: 14 }} />
                {stars.toLocaleString()}
              </Typography>
            )}
          </Box>
          {/* the activity, when the title above does not already name it */}
          {activity && (activity.isNew || activity.title !== label) && (
            <Typography
              data-testid="skill-activity"
              sx={{ ...T.text, mt: "2px", overflowWrap: "anywhere" }}
            >
              {activity.title !== label && (
                <Box component="strong" sx={{ fontWeight: 600 }}>
                  {activity.title}
                </Box>
              )}
              {activity.isNew && (
                <Box component="span" sx={{ color: "text.secondary" }}>
                  {activity.title !== label && " · "}
                  New activity, not in the ontology yet
                </Box>
              )}
            </Typography>
          )}
          <Typography sx={{ ...T.text, color: "text.secondary", mt: "2px" }}>
            {under && (
              <>
                Placed under{" "}
                <Box
                  component="strong"
                  sx={{ fontWeight: 600, color: "text.primary" }}
                >
                  {under}
                </Box>
              </>
            )}
            {under && confidence && " · "}
            {confidence && `Placement confidence ${confidence}`}
          </Typography>
        </Box>
        {/* While the flow is edited, its own buttons take the answer: an
            Accept up here would drop what was drawn. */}
        {!draft && (
          <Stack direction="row" alignItems="center" gap={1}>
            {pending ? (
              <>
                <Button
                  size="small"
                  sx={faceSx()}
                  onClick={() => {
                    setDraft(flow);
                    setRejecting(false);
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="small"
                  disableElevation
                  aria-expanded={rejecting}
                  sx={
                    rejecting
                      ? {
                          ...faceSx(gh.red),
                          borderColor: gh.red,
                          "&:hover": {
                            bgcolor: gh.faceHover,
                            borderColor: gh.red,
                          },
                        }
                      : filledSx(gh.red, gh.redHover)
                  }
                  onClick={() => setRejecting(!rejecting)}
                >
                  {rejecting ? "Cancel" : "Reject"}
                </Button>
                <Button
                  size="small"
                  disableElevation
                  sx={filledSx(gh.green, gh.greenHover)}
                  onClick={() => {
                    setRejecting(false);
                    onDecide("accepted");
                  }}
                >
                  Accept
                </Button>
              </>
            ) : (
              <>
                <Box
                  component="span"
                  data-testid="skill-status"
                  sx={{
                    ...T.text,
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                    color: p.status === "rejected" ? colors.bad : colors.ok,
                  }}
                >
                  {OUTCOME_LABEL[p.status]}
                </Box>
                <Button size="small" sx={faceSx()} onClick={onUndecide}>
                  Undo
                </Button>
              </>
            )}
          </Stack>
        )}
      </Box>

      {p.status === "rejected" && (
        <Typography sx={{ ...T.text, color: colors.bad }}>
          {[
            p.decision?.reason,
            p.decision?.doesNotBelong &&
              under &&
              `Does not belong under ${under}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Typography>
      )}
      {pending && rejecting && !draft && (
        <RejectPanel
          under={under}
          hint="Recorded with the rejection; the hierarchy is not changed."
          onReject={(d) => {
            setRejecting(false);
            onDecide("rejected", d);
          }}
          dark={dark}
        />
      )}

      {flags.length > 0 && (
        <Stack direction="row" flexWrap="wrap" gap="6px" aria-label="Flags">
          {flags.map((f, i) => (
            <Chip
              key={i}
              size="small"
              variant="outlined"
              label={textList(f.t)[0]}
              title={textList(f.t)[0]}
              sx={{
                ...T.small,
                maxWidth: "100%",
                color: flagColor(f.k),
                borderColor: flagColor(f.k),
              }}
            />
          ))}
        </Stack>
      )}

      {rationale.length > 0 && (
        <Box>
          <Typography sx={{ ...T.label, color: "text.secondary" }}>
            Why it belongs here
          </Typography>
          <Typography
            sx={{
              ...T.text,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
            }}
          >
            {rationale.join("\n")}
          </Typography>
        </Box>
      )}
      {source.length > 0 && (
        <Typography
          sx={{
            ...T.small,
            color: "text.secondary",
            overflowWrap: "anywhere",
          }}
        >
          Source: {source.join(" ")}
        </Typography>
      )}

      {profile.length > 0 && (
        <Box>
          <Button
            size="small"
            color="inherit"
            aria-expanded={profileOpen}
            aria-controls={`skill-profile-${p.id}`}
            onClick={() => setProfileOpen(!profileOpen)}
            endIcon={
              <ExpandMoreIcon
                sx={{
                  transform: profileOpen ? "rotate(180deg)" : "none",
                  transition: "transform 120ms",
                }}
              />
            }
            sx={{ ...T.label, px: 0, textTransform: "none" }}
          >
            Skill profile
          </Button>
          <Collapse in={profileOpen} id={`skill-profile-${p.id}`} unmountOnExit>
            <Box
              sx={{
                mt: "8px",
                p: "16px",
                border: `1px solid ${line}`,
                borderRadius: "8px",
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                gap: "16px",
              }}
            >
              {profile.map((x) => (
                <Box key={x.label} sx={{ minWidth: 0 }}>
                  <Typography sx={{ ...T.label, color: "text.secondary" }}>
                    {x.label}
                  </Typography>
                  <Box
                    component="ul"
                    sx={{
                      m: 0,
                      pl: "18px",
                      "& li": {
                        ...T.text,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      },
                    }}
                  >
                    {x.items.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </Box>
                </Box>
              ))}
            </Box>
          </Collapse>
        </Box>
      )}

      <Box>
        {shown && (
          <SkillCanvas
            algorithm={draft ?? flow}
            dark={dark}
            editing={!!draft}
            parts={
              draft
                ? partOptionsFor(p.nodeId, [
                    ...p.steps,
                    ...algorithmToProposal(draft).steps,
                  ])
                : undefined
            }
            onChange={setDraft}
          />
        )}
        <Stack
          direction="row"
          alignItems="center"
          flexWrap="wrap"
          gap={1}
          sx={{ mt: 1.5 }}
        >
          {draft && (
            <>
              <Button
                variant="contained"
                color="success"
                size="small"
                disableElevation
                sx={{ borderRadius: "6px", px: 2 }}
                onClick={saveDraft}
              >
                Save and accept
              </Button>
              <Button
                size="small"
                color="inherit"
                onClick={() => setDraft(null)}
              >
                Close
              </Button>
            </>
          )}
          {unlinked > 0 && (
            <Typography sx={{ ...T.small, color: colors.warn }}>
              {plural(unlinked, "step", "steps")} not linked to an activity
            </Typography>
          )}
        </Stack>
      </Box>
    </Stack>
  );
};

/** The flow on the platform's canvas. The canvas reads a performance model
 * as Markdown, which could load remote images, so a skill's is shown under
 * it as text and is put back on what the canvas returns. */
const SkillCanvas = ({
  algorithm,
  dark,
  editing,
  parts,
  onChange,
}: {
  algorithm: IAlgorithm;
  dark: boolean;
  editing: boolean;
  parts?: PartOption[];
  onChange: (next: IAlgorithm) => void;
}) => {
  const model = algorithm.performance_model;
  const drawn = useMemo(
    () => ({ ...algorithm, performance_model: "" }),
    [algorithm],
  );
  const said = textList(model)[0];
  return (
    <>
      {/* a canvas fits its chart when it mounts, not when it turns to
          editing, which makes the chart larger */}
      <ReactFlowProvider key={editing ? "edit" : "view"}>
        <AlgorithmFlowVisualizer
          algorithm={drawn}
          isDarkMode={dark}
          editing={editing}
          parts={parts}
          // looking at a flow never changes it
          onChange={
            editing
              ? (next) => onChange({ ...next, performance_model: model })
              : undefined
          }
        />
      </ReactFlowProvider>
      {said && (
        <Typography
          sx={{
            ...T.small,
            color: "text.secondary",
            mt: 1,
            overflowWrap: "anywhere",
          }}
        >
          Performance model: {said}
        </Typography>
      )}
    </>
  );
};

export default SkillFlowcharts;
