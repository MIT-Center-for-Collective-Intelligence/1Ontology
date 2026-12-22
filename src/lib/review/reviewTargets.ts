/**
 * The proposals a review opens on: each AI skill's proposal itself, not the
 * activity it maps to and not the parent it is proposed under. `id` is the
 * proposal's id (its temporary node is opened from that). `title` is the
 * skill's readable title (else its catalog name) under "(AI skill)";
 * `parentTitle` is the activity it
 * would be placed under.
 */
export type ReviewTarget = {
  id: string;
  title: string;
  parentTitle?: string;
  proposals: number;
  pending: number;
  /** The skill's type from SkillsMP, when the proposal carries one. */
  skillType?: string;
};

export function reviewTargets(
  proposals: {
    id: string;
    nodeId: string;
    parentId?: string | null;
    nodeTitle?: string | null;
    status?: string;
    skillFlowchart?: {
      skillName?: string;
      skillTitle?: string;
      skillType?: string;
      proposedNode?: {
        title?: string;
        parentTitle?: string;
      } | null;
    } | null;
  }[],
): ReviewTarget[] {
  const out = new Map<string, ReviewTarget>();
  for (const p of proposals) {
    const skill = p.skillFlowchart;
    // Only a skill's proposal is a target of its own: an activity's own
    // flow proposal is reviewed from the activity, not listed here.
    if (!skill) continue;
    const proposed = skill.proposedNode;
    const title = `(AI skill) ${
      skill.skillTitle || skill.skillName || p.nodeTitle || p.nodeId
    }`;
    const parentTitle =
      proposed?.parentTitle ||
      proposed?.title ||
      (typeof p.nodeTitle === "string" && p.nodeTitle.trim()) ||
      (typeof p.parentId === "string" && p.parentId) ||
      undefined;
    const skillType = typeof skill.skillType === "string" ? skill.skillType.trim() : "";
    const t = out.get(p.id) || {
      id: p.id,
      title,
      ...(parentTitle ? { parentTitle: String(parentTitle) } : {}),
      ...(skillType ? { skillType } : {}),
      proposals: 0,
      pending: 0,
    };
    t.proposals += 1;
    if (p.status === "pending") t.pending += 1;
    out.set(p.id, t);
  }
  return [...out.values()];
}
