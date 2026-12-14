/**
 * The skills the outline lists, from the review API's `skills` action. A
 * skill mapped to an activity in the ontology is listed under that activity.
 * One mapped to an activity that is not in the ontology yet is listed under
 * that new activity, shown as its own row under the parent it is proposed
 * for. Names and titles come from third-party skills: shown as text only.
 */
export type OutlineSkill = {
  /** The proposal's id: the row opens that proposal's temporary node. */
  id: string;
  /** The skill's catalog name: what tells two skills apart. */
  name: string;
  title: string | null;
  /** What the row shows: the skill's readable title, else its catalog name. */
  label: string;
};

export type OutlineNewActivity = {
  /** The id the proposal gives the activity; no node has it yet. */
  nodeId: string;
  title: string;
  skills: OutlineSkill[];
};

export type OutlineSkillEntry = {
  /** The proposal's id. */
  id: string;
  nodeId: string;
  name: string;
  title: string | null;
  parentId?: string | null;
  nodeTitle?: string | null;
  /** Whether the activity is not in the ontology yet. */
  isNew?: boolean;
};

const addOnce = (list: OutlineSkill[], skill: OutlineSkill) => {
  if (!list.some((s) => s.name === skill.name)) list.push(skill);
};

const skillKey = (name: string) => name.trim().toLowerCase();

export function groupOutlineSkills(entries: OutlineSkillEntry[]): {
  byNode: Map<string, OutlineSkill[]>;
  newByParent: Map<string, OutlineNewActivity[]>;
} {
  const byNode = new Map<string, OutlineSkill[]>();
  const newByParent = new Map<string, OutlineNewActivity[]>();
  for (const e of entries) {
    // Titled by the activity its proposal is for, else by its own title.
    const skill = {
      id: e.id,
      name: e.name,
      title: (e.nodeTitle || "").trim() || e.title,
      label: (e.title || "").trim() || e.name,
    };
    if (e.isNew && e.parentId) {
      const under = newByParent.get(e.parentId) || [];
      let activity = under.find((a) => a.nodeId === e.nodeId);
      if (!activity) {
        activity = {
          nodeId: e.nodeId,
          title: (e.nodeTitle || "").trim() || e.nodeId,
          skills: [],
        };
        under.push(activity);
        newByParent.set(e.parentId, under);
      }
      addOnce(activity.skills, skill);
      continue;
    }
    const list = byNode.get(e.nodeId) || [];
    addOnce(list, skill);
    byNode.set(e.nodeId, list);
  }
  // A skill is listed once: a proposal that puts it under a new activity the
  // LLM picked is the placement to act on, so the plain row under whatever
  // activity it also maps to is left out.
  const asNew = new Set(
    [...newByParent.values()]
      .flatMap((activities) => activities.flatMap((a) => a.skills))
      .map((s) => skillKey(s.name)),
  );
  for (const [nodeId, skills] of [...byNode]) {
    const kept = skills.filter((s) => !asNew.has(skillKey(s.name)));
    if (kept.length) byNode.set(nodeId, kept);
    else byNode.delete(nodeId);
  }
  for (const under of newByParent.values())
    under.sort((a, b) => a.title.localeCompare(b.title));
  return { byNode, newByParent };
}
