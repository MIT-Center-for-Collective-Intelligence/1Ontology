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
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import StarIcon from "@mui/icons-material/Star";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";
import { ReactFlowProvider } from "@xyflow/react";
import ReactMarkdown from "react-markdown";
import { IActivity, IAlgorithm } from "@components/types/INode";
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
import { splitSkillMd } from "@components/lib/review/skillMd";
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
  /** A way out, shown in the header, when the skill is open on its own page. */
  exit?: { label: string; onExit: () => void };
};

type Decision = Partial<NonNullable<AlgorithmProposal["decision"]>>;

const SkillFlowcharts = ({
  proposals,
  appName,
  user,
  dark,
  partOptionsFor,
  activityOf,
  exit,
}: Props) => {
  const { line, cardSx, colors, faceSx } = reviewStyles(dark);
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
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          px: { xs: 2, md: 3 },
          py: "14px",
          borderBottom: `1px solid ${line}`,
        }}
      >
        <AutoAwesomeIcon
          aria-hidden
          sx={{ fontSize: 18, color: dark ? "#c4b5fd" : "#7c3aed" }}
        />
        <Typography component="h3" sx={{ ...T.title, fontSize: 15 }}>
          {docs.length > 1 ? "AI-skill flowcharts" : "AI-skill flowchart"}
        </Typography>
        <Box
          component="span"
          sx={{
            ...T.small,
            fontWeight: 600,
            px: "9px",
            py: "2px",
            borderRadius: "999px",
            color: pending ? colors.warn : colors.ok,
            bgcolor: pending
              ? dark
                ? "rgba(233,191,107,0.12)"
                : "rgba(141,90,13,0.08)"
              : dark
                ? "rgba(143,215,173,0.12)"
                : "rgba(42,138,92,0.08)",
          }}
        >
          {pending
            ? `${pending} to review`
            : docs.length > 1
              ? "all reviewed"
              : "reviewed"}
        </Box>
        {exit && (
          <Button
            size="small"
            onClick={() => {
              // an answer given here is only kept once it is saved
              if (
                dirty &&
                !window.confirm(
                  "Your answer is not saved yet. Leave without saving it?",
                )
              )
                return;
              exit.onExit();
            }}
            startIcon={
              <ArrowBackRoundedIcon sx={{ fontSize: "17px !important" }} />
            }
            sx={{ ...faceSx(), ml: "auto", textTransform: "none" }}
          >
            {exit.label}
          </Button>
        )}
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
          sx={{ p: { xs: 2, md: 3 } }}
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

/**
 * The instruction behind a task card picked in the flow. Its text comes from the
 * proposal and is shown as text only. The activity match may still be unresolved:
 * the flow can be approved either way, and the step is saved as written.
 */
const StepInstruction = ({
  task,
  pending,
  matchedTitle,
  dark,
  onApprove,
  onClose,
}: {
  task: IActivity;
  pending: boolean;
  matchedTitle: string | null;
  dark: boolean;
  onApprove: () => void;
  onClose: () => void;
}) => {
  const { colors, gh, faceSx, filledSx } = reviewStyles(dark);
  const instruction = task.instruction?.trim();
  return (
    <Panel
      title="Step instruction"
      titleId={`skill-step-instruction-${task.id}`}
      dark={dark}
      actions={
        <>
          {pending && (
            <Button
              size="small"
              disableElevation
              sx={filledSx(gh.green, gh.greenHover)}
              onClick={onApprove}
            >
              Approve flow
            </Button>
          )}
          <Button size="small" sx={faceSx()} onClick={onClose}>
            Close step
          </Button>
        </>
      }
    >
      <Typography sx={{ ...T.title, overflowWrap: "anywhere" }}>
        {task.name}
      </Typography>
      <Box
        data-testid="activity-match"
        sx={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "6px",
          mt: "10px",
          ...T.small,
          fontWeight: 500,
          color: matchedTitle ? colors.ok : colors.warn,
        }}
      >
        {matchedTitle
          ? `Matched activity: ${matchedTitle}`
          : "Activity match unresolved — this step is not linked to an activity"}
      </Box>
      {!matchedTitle && pending && (
        <Typography sx={{ ...T.small, color: "text.secondary", mt: "4px" }}>
          You can still approve the flow; the step is kept as written.
        </Typography>
      )}
      <Typography
        data-testid="step-instruction"
        sx={{
          fontSize: 14,
          lineHeight: 1.65,
          mt: "14px",
          maxWidth: READABLE,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        {instruction || "No separate instruction was recorded for this step."}
      </Typography>
    </Panel>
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
  const { colors, gh, faceSx, filledSx } = reviewStyles(dark);
  // The flow being edited; null while it is only looked at.
  const [draft, setDraft] = useState<IAlgorithm | null>(null);
  const [task, setTask] = useState<IActivity | null>(null);
  const editing = !!draft;
  // Leaving the tab or starting an edit closes the step instruction.
  useEffect(() => {
    if (!shown || editing) setTask(null);
  }, [shown, editing]);
  const flowRef = useRef<HTMLDivElement>(null);
  const [rejecting, setRejecting] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const s = p.skillFlowchart;
  const url = safeHttpUrl(s.sourceUrl);
  // The SKILL.md itself, shown as the proposed activity's description.
  const rawSourceUrl = rawSkillUrl(url);
  const author = textList(s.author)[0];
  // The skill is titled by its readable title, as "(AI skill) Draw
  // Diagrams in Excalidraw", else by its catalog name.
  const label = skillLabel(p);
  const stars = Number.isFinite(s.stars) ? (s.stars as number) : null;
  const confidence = confidenceText(s.confidence);
  // What the proposed activity does, when the proposal carries a description
  // (it is not in the ontology yet).
  const description = textList(
    (s.proposedNode as { description?: unknown } | undefined)?.description,
  )[0];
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

  const actions = !draft && (
    // While the flow is edited, its own buttons take the answer: an Accept
    // up here would drop what was drawn.
    <Stack direction="row" alignItems="center" gap={1}>
      {pending ? (
        <>
          <Button
            size="small"
            sx={faceSx()}
            onClick={() => {
              setDraft(flow);
              setRejecting(false);
              // the flow is at the bottom: bring it into view to edit it
              requestAnimationFrame(() =>
                flowRef.current?.scrollIntoView?.({
                  behavior: "smooth",
                  block: "start",
                }),
              );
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
                    "&:hover": { bgcolor: gh.faceHover, borderColor: gh.red },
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
              ...T.small,
              fontWeight: 600,
              whiteSpace: "nowrap",
              px: "10px",
              py: "3px",
              borderRadius: "999px",
              border: "1px solid",
              color: p.status === "rejected" ? colors.bad : colors.ok,
              borderColor: p.status === "rejected" ? colors.bad : colors.ok,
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
  );

  return (
    <Stack gap="16px">
      <Panel
        title="Title"
        titleId={`skill-title-${p.id}`}
        actions={actions}
        dark={dark}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "baseline",
            flexWrap: "wrap",
            columnGap: "12px",
            rowGap: "4px",
          }}
        >
          {url ? (
            <Link
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              underline="hover"
              sx={TITLE_SX}
            >
              {label}
              <OpenInNewIcon
                titleAccess="Opens in a new tab"
                sx={{ ml: "8px", fontSize: 16, verticalAlign: "-2px" }}
              />
            </Link>
          ) : (
            <Typography component="span" sx={TITLE_SX}>
              {label}
            </Typography>
          )}
        </Box>
        {(author || stars !== null) && (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              columnGap: "14px",
              rowGap: "4px",
              mt: "6px",
              ...T.text,
              color: "text.secondary",
            }}
          >
            {author && <span>by {author}</span>}
            {stars !== null && (
              <Box
                component="span"
                aria-label={plural(stars, "star", "stars")}
                sx={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <StarIcon aria-hidden sx={{ fontSize: 15, color: "#e3b341" }} />
                {stars.toLocaleString()}
              </Box>
            )}
          </Box>
        )}
        {/* the activity, when the title above does not already name it */}
        {activity && (activity.isNew || activity.title !== label) && (
          <Box
            data-testid="skill-activity"
            sx={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
              mt: "14px",
              overflowWrap: "anywhere",
            }}
          >
            <Typography component="span" sx={EYEBROW_SX}>
              Activity
            </Typography>
            {activity.title !== label && (
              <Typography component="span" sx={{ ...T.text, fontWeight: 600 }}>
                {activity.title}
              </Typography>
            )}
            {activity.isNew && (
              <Box
                component="span"
                title="Not in the ontology yet"
                sx={{
                  ...T.small,
                  fontWeight: 600,
                  px: "8px",
                  py: "1px",
                  borderRadius: "999px",
                  color: colors.ok,
                  border: "1px solid",
                  borderColor: colors.ok,
                }}
              >
                New activity
              </Box>
            )}
          </Box>
        )}
        {description && (
          <Typography
            sx={{
              fontSize: 14,
              lineHeight: 1.6,
              color: "text.secondary",
              mt: "8px",
              maxWidth: READABLE,
            }}
          >
            {description}
          </Typography>
        )}
        {flags.length > 0 && (
          <Stack
            direction="row"
            flexWrap="wrap"
            gap="6px"
            aria-label="Flags"
            sx={{ mt: "14px" }}
          >
            {flags.map((f, i) => (
              <Chip
                key={i}
                size="small"
                variant="outlined"
                label={textList(f.t)[0]}
                title={textList(f.t)[0]}
                sx={{
                  ...T.small,
                  height: 22,
                  maxWidth: "100%",
                  color: flagColor(f.k),
                  borderColor: flagColor(f.k),
                }}
              />
            ))}
          </Stack>
        )}
      </Panel>

      {p.status === "rejected" && (
        <Typography sx={{ ...T.text, color: colors.bad, px: "4px" }}>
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

      {rawSourceUrl && (
        <SkillMd sourceUrl={rawSourceUrl} pageUrl={url} dark={dark} />
      )}

      {(under || confidence || rationale.length > 0 || source.length > 0) && (
        <Panel title="Placement" titleId={`skill-place-${p.id}`} dark={dark}>
          {(under || confidence) && (
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: "12px 24px",
              }}
            >
              {under && (
                <Typography sx={{ fontSize: 14, lineHeight: 1.5 }}>
                  <Box component="span" sx={{ color: "text.secondary" }}>
                    Placed under{" "}
                  </Box>
                  <Box component="strong" sx={{ fontWeight: 600 }}>
                    {under}
                  </Box>
                </Typography>
              )}
              {confidence && (
                <Confidence
                  value={s.confidence}
                  text={confidence}
                  colors={colors}
                  dark={dark}
                />
              )}
            </Box>
          )}
          {rationale.length > 0 && (
            <Box sx={{ mt: under || confidence ? "16px" : 0 }}>
              <Typography sx={EYEBROW_SX}>Why it belongs here</Typography>
              <Typography
                sx={{
                  fontSize: 14,
                  lineHeight: 1.6,
                  mt: "4px",
                  maxWidth: READABLE,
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
                mt: "14px",
                overflowWrap: "anywhere",
              }}
            >
              Source: <Linked text={source.join(" ")} />
            </Typography>
          )}
        </Panel>
      )}

      {profile.length > 0 && (
        <Panel
          titleId={`skill-profile-title-${p.id}`}
          dark={dark}
          divided={profileOpen}
          bodySx={{ p: 0 }}
          title={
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
              sx={{
                ...HEADING_SX,
                px: "6px",
                mx: "-6px",
                textTransform: "none",
              }}
            >
              Skill profile
            </Button>
          }
        >
          <Collapse in={profileOpen} id={`skill-profile-${p.id}`} unmountOnExit>
            <Box
              sx={{
                p: 2,
                display: "grid",
                gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
                gap: "20px 32px",
              }}
            >
              {profile.map((x) => (
                <Box key={x.label} sx={{ minWidth: 0 }}>
                  <Typography sx={EYEBROW_SX}>{x.label}</Typography>
                  <Box
                    component="ul"
                    sx={{
                      m: 0,
                      mt: "6px",
                      pl: "18px",
                      "& li": {
                        ...T.text,
                        lineHeight: 1.6,
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      },
                      "& li + li": { mt: "2px" },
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
        </Panel>
      )}

      {/* The flow chart is its own property, apart from the description. */}
      <Box ref={flowRef} sx={{ scrollMarginTop: "96px" }}>
        <Panel
          title="FlowChart"
          titleId={`skill-flow-${p.id}`}
          dark={dark}
          bodySx={{ px: 0, py: "16px" }}
          actions={
            <>
              {unlinked > 0 && (
                <Box
                  component="span"
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    ...T.small,
                    fontWeight: 500,
                    color: colors.warn,
                  }}
                >
                  <WarningAmberIcon aria-hidden sx={{ fontSize: 15 }} />
                  {plural(unlinked, "step", "steps")} not linked to an activity
                </Box>
              )}
              {draft && (
                <>
                  <Button
                    size="small"
                    disableElevation
                    sx={filledSx(gh.green, gh.greenHover)}
                    onClick={saveDraft}
                  >
                    Save and accept
                  </Button>
                  <Button
                    size="small"
                    sx={faceSx()}
                    onClick={() => setDraft(null)}
                  >
                    Close
                  </Button>
                </>
              )}
            </>
          }
        >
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
              onTaskSelect={setTask}
            />
          )}
        </Panel>
      </Box>
      {task && !draft && (
        <StepInstruction
          task={task}
          pending={pending}
          matchedTitle={
            task.partId
              ? (partOptionsFor(p.nodeId, []).find((o) => o.id === task.partId)
                  ?.title ?? task.partId)
              : null
          }
          dark={dark}
          onApprove={() => {
            onDecide("accepted");
            setTask(null);
          }}
          onClose={() => setTask(null)}
        />
      )}
    </Stack>
  );
};

/** Lines of running text stay this wide at most, to be read. */
const READABLE = "88ch";

const TITLE_SX = {
  fontSize: 20,
  fontWeight: 600,
  lineHeight: 1.35,
  overflowWrap: "anywhere",
} as const;

/** A panel's name, as the node page names its properties. */
const HEADING_SX = {
  fontSize: 13,
  fontWeight: 600,
  lineHeight: 1.5,
  letterSpacing: "0.01em",
} as const;

/** A small label over a value. */
const EYEBROW_SX = {
  fontSize: 11,
  fontWeight: 600,
  lineHeight: 1.5,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "text.secondary",
} as const;

/**
 * One property of the skill, as the node page shows one: a header bar with
 * its name and its actions, then its content. Defined here, not inside a
 * component, so a re-render does not remount what it holds (the canvas).
 */
const Panel = ({
  title,
  titleId,
  actions,
  children,
  dark,
  divided = true,
  bodySx,
}: {
  title: React.ReactNode;
  titleId: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  dark: boolean;
  /** A line under the header: none while the body is folded away. */
  divided?: boolean;
  bodySx?: object;
}) => {
  const { edge, line } = reviewStyles(dark);
  return (
    <Box
      component="section"
      aria-labelledby={titleId}
      sx={{
        minWidth: 0,
        border: `1px solid ${edge}`,
        borderRadius: "10px",
        overflow: "hidden",
        bgcolor: dark ? "#202124" : "#ffffff",
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px 12px",
          minHeight: 46,
          px: 2,
          py: "6px",
          bgcolor: dark ? "#27282b" : "#f6f8fa",
          borderBottom: divided ? `1px solid ${line}` : "none",
        }}
      >
        <Box id={titleId} component="h4" sx={{ m: 0, ...HEADING_SX }}>
          {title}
        </Box>
        {actions && (
          <Box
            sx={{
              ml: "auto",
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "8px",
            }}
          >
            {actions}
          </Box>
        )}
      </Box>
      {children && <Box sx={{ p: 2, ...bodySx }}>{children}</Box>}
    </Box>
  );
};

/** How sure the placement is: its words, and a bar when it is a number. */
const Confidence = ({
  value,
  text,
  colors,
  dark,
}: {
  value: unknown;
  text: string;
  colors: { ok: string; warn: string; bad: string };
  dark: boolean;
}) => {
  const share =
    typeof value === "number" && value >= 0 && value <= 1 ? value : null;
  const color =
    share === null
      ? colors.warn
      : share >= 0.75
        ? colors.ok
        : share >= 0.5
          ? colors.warn
          : colors.bad;
  return (
    <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
      <Typography
        sx={{ ...T.text, color: "text.secondary", whiteSpace: "nowrap" }}
      >
        Placement confidence{" "}
        <Box component="strong" sx={{ color: "text.primary", fontWeight: 600 }}>
          {text}
        </Box>
      </Typography>
      {share !== null && (
        <Box
          role="meter"
          aria-label="Placement confidence"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          sx={{
            width: 96,
            height: 6,
            borderRadius: "999px",
            overflow: "hidden",
            bgcolor: dark ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.1)",
          }}
        >
          <Box
            sx={{
              width: `${Math.round(share * 100)}%`,
              height: "100%",
              borderRadius: "999px",
              bgcolor: color,
            }}
          />
        </Box>
      )}
    </Box>
  );
};

/** Third-party text with its http(s) addresses as links; the rest stays text. */
const Linked = ({ text }: { text: string }) => (
  <>
    {text.split(/(\s+)/).map((part, i) => {
      const href = /^https?:\/\//i.test(part) ? safeHttpUrl(part) : null;
      return href ? (
        <Link
          key={i}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          underline="hover"
          sx={{ overflowWrap: "anywhere" }}
        >
          {part}
        </Link>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      );
    })}
  </>
);

/** The raw file of a skill's SKILL.md, from its GitHub page address. */
const rawSkillUrl = (sourceUrl: string | null): string | null => {
  if (!sourceUrl) return null;
  try {
    const u = new URL(sourceUrl);
    if (u.hostname !== "github.com") return null;
    const [owner, repo, blob, ref, ...rest] = u.pathname
      .split("/")
      .filter(Boolean);
    if (!owner || !repo || blob !== "blob" || !ref || !rest.length) return null;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${rest.join("/")}`;
  } catch {
    return null;
  }
};

/** How tall the SKILL.md is shown until it is opened in full. */
const COLLAPSED_PX = 320;

/**
 * The skill's SKILL.md, as the description of the activity it proposes: its
 * front matter as a lead and tags, then its Markdown, folded to a few
 * paragraphs until it is opened. The file is third-party text: it is fetched
 * from GitHub raw and rendered as Markdown without raw HTML or remote images.
 */
const SkillMd = ({
  sourceUrl,
  pageUrl,
  dark,
}: {
  sourceUrl: string;
  /** The file's page on GitHub, linked from the header. */
  pageUrl: string | null;
  dark: boolean;
}) => {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setText(null);
    setFailed(false);
    setOpen(false);
    fetch(sourceUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return response.text();
      })
      .then((body) => {
        if (!cancelled) setText(body.slice(0, 200000));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [sourceUrl]);
  const md = useMemo(() => (text === null ? null : splitSkillMd(text)), [text]);
  // Folded only when there is more to show than the fold leaves out.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight > COLLAPSED_PX + 48);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [md]);

  const { line } = reviewStyles(dark);
  const panelBg = dark ? "#202124" : "#ffffff";
  const codeBg = dark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.05)";
  const version = md?.meta.version
    ? /^\d/.test(md.meta.version)
      ? `v${md.meta.version}`
      : md.meta.version
    : null;
  const tagSx = {
    ...T.small,
    px: "8px",
    py: "1px",
    borderRadius: "999px",
    border: `1px solid ${line}`,
    color: "text.secondary",
    whiteSpace: "nowrap",
  };
  const folded = overflows && !open;

  return (
    <Panel
      title="Description"
      titleId={`skill-md-${sourceUrl}`}
      dark={dark}
      actions={
        <>
          {md?.meta.license && (
            <Box component="span" sx={tagSx}>
              {md.meta.license}
            </Box>
          )}
          {version && (
            <Box component="span" sx={tagSx}>
              {version}
            </Box>
          )}
          {pageUrl && (
            <Link
              href={pageUrl}
              target="_blank"
              rel="noopener noreferrer"
              underline="hover"
              sx={{
                ...T.small,
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              SKILL.md
              <OpenInNewIcon
                titleAccess="Opens in a new tab"
                sx={{ fontSize: 13 }}
              />
            </Link>
          )}
        </>
      }
    >
      {failed ? (
        <Typography sx={{ ...T.text, color: "text.secondary" }}>
          The skill&apos;s SKILL.md could not be loaded.
        </Typography>
      ) : md === null ? (
        <Typography sx={{ ...T.text, color: "text.secondary" }}>
          Loading the skill&apos;s SKILL.md…
        </Typography>
      ) : (
        <>
          {md.meta.description && (
            <Typography
              sx={{
                fontSize: 15,
                lineHeight: 1.6,
                maxWidth: READABLE,
                pb: "14px",
                mb: "14px",
                borderBottom: `1px solid ${line}`,
              }}
            >
              {md.meta.description}
            </Typography>
          )}
          <Box sx={{ position: "relative" }}>
            <Box
              ref={bodyRef}
              sx={{
                maxWidth: READABLE,
                maxHeight: folded ? COLLAPSED_PX : "none",
                overflow: "hidden",
                color: "text.primary",
                "& > :first-of-type": { mt: 0 },
                "& h1": {
                  fontSize: 18,
                  fontWeight: 650,
                  lineHeight: 1.35,
                  mt: "20px",
                  mb: "8px",
                },
                "& h2": {
                  fontSize: 15,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  mt: "22px",
                  mb: "8px",
                  pb: "6px",
                  borderBottom: `1px solid ${line}`,
                },
                "& h3, & h4, & h5, & h6": {
                  fontSize: 14,
                  fontWeight: 600,
                  lineHeight: 1.4,
                  mt: "16px",
                  mb: "6px",
                },
                "& p": { fontSize: 14, lineHeight: 1.65, my: "8px" },
                "& ul, & ol": { pl: "22px", my: "8px" },
                "& li": { fontSize: 14, lineHeight: 1.6, my: "3px" },
                "& li > p": { my: 0 },
                "& code": {
                  fontFamily:
                    "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                  fontSize: 12.5,
                  px: "5px",
                  py: "1px",
                  borderRadius: "4px",
                  bgcolor: codeBg,
                  overflowWrap: "anywhere",
                },
                "& pre": {
                  p: "12px 14px",
                  my: "10px",
                  borderRadius: "8px",
                  bgcolor: codeBg,
                  overflowX: "auto",
                },
                "& pre code": {
                  p: 0,
                  bgcolor: "transparent",
                  overflowWrap: "normal",
                },
                "& blockquote": {
                  m: "10px 0",
                  pl: "12px",
                  borderLeft: `3px solid ${line}`,
                  color: "text.secondary",
                },
                "& hr": {
                  border: 0,
                  borderTop: `1px solid ${line}`,
                  my: "16px",
                },
                "& a": { color: "primary.main" },
              }}
            >
              <ReactMarkdown
                skipHtml
                components={{
                  a: ({ href, children }) => (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  ),
                  img: ({ alt }) => <span>[image: {alt || ""}]</span>,
                }}
              >
                {md.body}
              </ReactMarkdown>
            </Box>
            {folded && (
              <Box
                aria-hidden
                sx={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 0,
                  height: 72,
                  pointerEvents: "none",
                  background: `linear-gradient(to bottom, transparent, ${panelBg})`,
                }}
              />
            )}
          </Box>
          {overflows && (
            <Button
              size="small"
              color="inherit"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              endIcon={
                <ExpandMoreIcon
                  sx={{
                    transform: open ? "rotate(180deg)" : "none",
                    transition: "transform 120ms",
                  }}
                />
              }
              sx={{
                ...T.text,
                fontWeight: 600,
                mt: "8px",
                ml: "-6px",
                px: "6px",
                textTransform: "none",
              }}
            >
              {open ? "Show less" : "Show the full SKILL.md"}
            </Button>
          )}
        </>
      )}
    </Panel>
  );
};

/** The tallest the canvas grows: a long flow is drawn large enough to read. */
const SKILL_CANVAS_MAX = 1500;

const SkillCanvas = ({
  algorithm,
  dark,
  editing,
  parts,
  onChange,
  onTaskSelect,
}: {
  algorithm: IAlgorithm;
  dark: boolean;
  editing: boolean;
  parts?: PartOption[];
  onChange: (next: IAlgorithm) => void;
  onTaskSelect?: (step: IActivity | null) => void;
}) => {
  // The canvas reads a performance model as Markdown, which could load
  // remote images, so a skill's is shown under it as text and is put back on
  // what the canvas returns.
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
          maxHeight={SKILL_CANVAS_MAX}
          miniMap={false}
          onTaskSelect={editing ? undefined : onTaskSelect}
          // looking at a flow never changes it
          onChange={
            editing
              ? (next) => onChange({ ...next, performance_model: model })
              : undefined
          }
        />
      </ReactFlowProvider>
      {said && (
        <Box sx={{ px: 2, pt: "14px" }}>
          <Typography sx={EYEBROW_SX}>Performance model</Typography>
          <Typography
            sx={{
              fontSize: 14,
              lineHeight: 1.6,
              mt: "4px",
              maxWidth: READABLE,
              overflowWrap: "anywhere",
            }}
          >
            {said}
          </Typography>
        </Box>
      )}
    </>
  );
};

export default SkillFlowcharts;
