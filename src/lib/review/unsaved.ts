import { ReviewDoc } from "@components/types/IProposal";
import { underOf } from "@components/components/Review/PlacePanel";

// What of a proposal a reviewer sets in steps 1 and 3: its answer and flow.
const answerOf = (d: ReviewDoc) =>
  JSON.stringify([
    d.status,
    d.decision && [
      d.decision.steps,
      d.decision.kind,
      d.decision.algorithm,
      d.decision.reason,
      !!d.decision.doesNotBelong,
    ],
  ]);

// The proposals that differ from what is stored, and how many changes that
// is: one for an answer or a flow, one for each generalization linked or
// unlinked. An activity not yet placed counts as under `home`.
export const unsavedIn = (
  docs: ReviewDoc[],
  stored: ReviewDoc[],
  home: string,
) => {
  const before = new Map(stored.map((d) => [d.id, d]));
  const list: ReviewDoc[] = [];
  let count = 0;
  for (const d of docs) {
    const was = before.get(d.id);
    if (!was) continue;
    if (answerOf(d) !== answerOf(was)) {
      list.push(d);
      count++;
      continue;
    }
    const ids = (x: ReviewDoc) =>
      (underOf(x) ?? [{ id: home }]).map((u) => u.id);
    const [a, b] = [ids(d), ids(was)];
    const n =
      a.filter((id) => !b.includes(id)).length +
      b.filter((id) => !a.includes(id)).length;
    if (n) list.push(d);
    count += n;
  }
  return { list, count };
};

/** A proposal's decision as the `save` action takes it. */
export const changeOf = (d: ReviewDoc) => ({
  proposalId: d.id,
  outcome: d.status === "pending" ? null : d.status,
  steps: d.decision?.steps,
  kind: d.decision?.kind,
  reason: d.decision?.reason,
  algorithm: d.decision?.algorithm,
  inheritance: d.decision?.inheritance,
  doesNotBelong: d.decision?.doesNotBelong,
  under: d.decision?.under,
});
