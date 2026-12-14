/**
 * AI-skill flowcharts among the proposals. They are algorithm proposals with
 * `skillFlowchart` set: a node can have several, and none of them is the
 * node's generalization proposal. One with a parentId proposes its activity
 * under that parent, often a new activity not in the ontology yet, and is
 * reviewed from that parent, in its skill section: a skill flowchart never
 * goes through the family's steps. Their text comes from third-party skills
 * and is untrusted: shown as text, linked only over http.
 */
import { IActivity, IAlgorithm } from "@components/types/INode";
import {
  AlgorithmProposal,
  ReviewDoc,
  SkillFlowchart,
} from "@components/types/IProposal";
import { proposalToAlgorithm } from "./algorithmBridge";

export type SkillProposal = AlgorithmProposal & {
  skillFlowchart: SkillFlowchart;
};

export const isSkillFlowchart = (d: ReviewDoc): d is SkillProposal =>
  !!d.skillFlowchart;

/** The skill flowcharts reviewed from a node, by name, apart from the rest:
 * the node's own, and those that propose an activity under it. The rest
 * keeps the skill flowcharts of other nodes, which are reviewed from their
 * own node. */
export function splitSkillFlowcharts(
  docs: ReviewDoc[],
  nodeId: string,
): { skills: SkillProposal[]; others: ReviewDoc[] } {
  const own = (d: ReviewDoc): d is SkillProposal =>
    isSkillFlowchart(d) &&
    (d.id === nodeId || d.nodeId === nodeId || d.parentId === nodeId);
  return {
    skills: docs
      .filter(own)
      .sort(
        (a, b) =>
          skillLabel(a).localeCompare(skillLabel(b)) ||
          catalogName(a).localeCompare(catalogName(b)) ||
          a.id.localeCompare(b.id),
      ),
    others: docs.filter((d) => !own(d)),
  };
}

const text = (v: unknown): string =>
  typeof v === "string"
    ? v.trim()
    : typeof v === "number" && Number.isFinite(v)
      ? String(v)
      : "";

/** What a skill is called on screen: "(AI skill) " and the readable title
 * the generator wrote for it, else its catalog name, else the activity its
 * proposal is for. */
export const skillLabel = (p: SkillProposal): string =>
  `(AI skill) ${
    text(p.skillFlowchart.skillTitle) ||
    text(p.skillFlowchart.skillName) ||
    text(p.skillFlowchart.skillId) ||
    text(p.nodeTitle) ||
    p.id
  }`;

/** The skill's short name in its catalog, or "" when it has none. */
export const catalogName = (p: SkillProposal): string =>
  text(p.skillFlowchart.skillName) || text(p.skillFlowchart.skillId);

/** Whatever the generator wrote for a list, as lines of text. */
export function textList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(text).filter(Boolean);
  const one = text(v);
  return one ? [one] : [];
}

/** The address if it is an absolute http(s) one; null for anything else. */
export function safeHttpUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** A fraction as a percentage; any other value as it was written. */
export function confidenceText(v: unknown): string | null {
  if (typeof v === "number" && v >= 0 && v <= 1)
    return `${Math.round(v * 100)}%`;
  return text(v) || null;
}

const hasTree = (a?: IAlgorithm | null): a is IAlgorithm =>
  !!a && Array.isArray(a.sub_activities);

/** The flowchart as generated. */
export const generatedFlow = (p: SkillProposal): IAlgorithm =>
  hasTree(p.algorithm)
    ? p.algorithm
    : proposalToAlgorithm(p.nodeTitle, p.steps, p.flowKind, p.flowNote);

/** The flowchart as decided, or as generated while it is undecided. */
export const currentFlow = (p: SkillProposal): IAlgorithm =>
  hasTree(p.decision?.algorithm) ? p.decision.algorithm : generatedFlow(p);

// One string for equal trees, whatever the order of their keys: Firestore
// does not keep it.
const stable = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(stable).join()}]`;
  if (v && typeof v === "object")
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`)
      .join()}}`;
  return JSON.stringify(v) ?? "null";
};

/** Whether two flowcharts are the same tree. Every step counts, also one not
 * linked to an activity, which the proposal's `steps` leave out. */
export const sameFlow = (a: IAlgorithm, b: IAlgorithm): boolean =>
  stable(a) === stable(b);

/** The names of the tasks that are not linked to an activity. */
export function unlinkedSteps(a: IAlgorithm): string[] {
  const out: string[] = [];
  const walk = (x: IActivity) => {
    if (x.type === "task" && !x.partId) out.push(x.name);
    (x.sub_activities || []).forEach(walk);
  };
  a.sub_activities.forEach(walk);
  return out;
}
