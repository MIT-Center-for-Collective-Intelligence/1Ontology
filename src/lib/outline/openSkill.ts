/**
 * The AI skill whose proposal is open, placed in the outline. A skill is not a
 * node: while its proposal is open it is shown as one temporary row under the
 * parent its proposal places it under (the one the LLM picked). The page loads
 * the outline's path through that same parent, so the parent is in the tree
 * and opening the path to the row expands it.
 */
import { TreeData } from "@components/types/INode";

export type OpenSkill = {
  /** The proposal's id, which is also the temporary node's id. */
  id: string;
  /** "(AI skill) …", as the temporary node is titled. */
  title: string;
  /** The node the skill is to be added under. */
  parentId: string;
};

export type OutlineRow = TreeData & {
  skillRow?: boolean;
  isLoadMore?: boolean;
  isLoadingPlaceholder?: boolean;
};

export const SKILL_ROW_SUFFIX = "::skill:";

/**
 * Rows that stand for a skill as if it were a node: one left in the ontology
 * as a node, and the open skill's own row on the page's path. Neither is
 * shown; the skill is only its temporary row.
 */
const isSkillAsNode = (row: OutlineRow, openId: string | undefined) =>
  !row.skillRow &&
  (!!row.name?.startsWith("(AI skill)") || (!!openId && row.nodeId === openId));

export function placeOpenSkill<R extends OutlineRow>(
  rows: R[],
  skill: OpenSkill | null,
): R[] {
  const out: R[] = [];
  for (const row of rows) {
    if (isSkillAsNode(row, skill?.id)) continue;
    let children = row.children as R[] | undefined;
    if (children?.length) {
      children = placeOpenSkill(children, skill);
      // A category that held only skill rows (the page puts a node it cannot
      // place under "[unclassified]") goes with them.
      if (row.category && children.length === 0) continue;
    }
    const isNodeRow =
      !row.category &&
      !row.isLoadMore &&
      !row.isLoadingPlaceholder &&
      !row.skillRow;
    if (skill && isNodeRow && row.nodeId === skill.parentId) {
      const skillRow = {
        // Its nodeId is the proposal's id: clicking it opens the proposal's
        // temporary node, which selects this row.
        id: `${row.id}${SKILL_ROW_SUFFIX}${skill.id}`,
        nodeId: skill.id,
        nodeType: row.nodeType,
        name: skill.title,
        category: false,
        skillRow: true,
      } as R;
      children = [...(children || []), skillRow];
    }
    out.push(children === row.children ? row : { ...row, children });
  }
  return out;
}
