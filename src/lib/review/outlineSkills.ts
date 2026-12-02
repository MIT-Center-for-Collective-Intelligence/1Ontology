/**
 * The skills the outline lists, from the review API's `skills` action. A
 * skill mapped to an activity in the ontology is listed under that activity.
 * One mapped to an activity that is not in the ontology yet is listed under
 * that new activity, shown as its own row under the parent it is proposed
 * for. Names and titles come from third-party skills: shown as text only.
 */
export type OutlineSkill = { name: string; title: string | null };

export type OutlineNewActivity = {
  /** The id the proposal gives the activity; no node has it yet. */
  nodeId: string;
  title: string;
  skills: OutlineSkill[];
};

export type OutlineSkillEntry = {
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

export function groupOutlineSkills(entries: OutlineSkillEntry[]): {
  byNode: Map<string, OutlineSkill[]>;
  newByParent: Map<string, OutlineNewActivity[]>;
} {
  const byNode = new Map<string, OutlineSkill[]>();
  const newByParent = new Map<string, OutlineNewActivity[]>();
  for (const e of entries) {
    // Titled by the activity its proposal is for, else by its own title.
    const skill = {
      name: e.name,
      title: (e.nodeTitle || "").trim() || e.title,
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
  for (const under of newByParent.values())
    under.sort((a, b) => a.title.localeCompare(b.title));
  return { byNode, newByParent };
}
