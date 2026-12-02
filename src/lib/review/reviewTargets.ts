/**
 * The nodes a review opens on: each family a child's proposal names as its
 * parent, and each proposal that is the top of its own review (no parent).
 * A family's own proposal counts with its children's. `skills` names the
 * agent skills the target's proposals were generated from, once each, by
 * the title of the activity each proposal is for (else the skill's title or
 * catalog name).
 */
export type ReviewTarget = {
  id: string;
  proposals: number;
  pending: number;
  skills: string[];
};

export function reviewTargets(
  proposals: {
    nodeId: string;
    parentId?: string | null;
    nodeTitle?: string | null;
    status?: string;
    skillFlowchart?: { skillName?: string; skillTitle?: string } | null;
  }[],
): ReviewTarget[] {
  const out = new Map<string, ReviewTarget>();
  for (const p of proposals) {
    const id = p.parentId || p.nodeId;
    const t = out.get(id) || { id, proposals: 0, pending: 0, skills: [] };
    t.proposals += 1;
    if (p.status === "pending") t.pending += 1;
    const skill = p.skillFlowchart;
    const label =
      skill &&
      ((typeof p.nodeTitle === "string" && p.nodeTitle.trim()) ||
        skill.skillTitle ||
        skill.skillName);
    if (label && !t.skills.includes(label)) t.skills.push(String(label));
    out.set(id, t);
  }
  return [...out.values()];
}
