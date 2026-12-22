import {
  algorithmToProposal,
  applyPartsToAlgorithm,
  proposalToAlgorithm,
} from "../../../src/lib/review/algorithmBridge";

const steps = [
  { id: "a1", title: "Read code", instruction: "Open the changed files." },
  { id: "a2", title: "Say hello", instruction: "Greet the author." },
];

describe("the proposal flow bridge", () => {
  it("keeps each step's instruction in its flow task and back in its steps", () => {
    const algorithm = proposalToAlgorithm("flow", steps, "sequence");
    expect(algorithm.sub_activities[0]).toMatchObject({
      type: "task",
      name: "Read code",
      partId: "a1",
      instruction: "Open the changed files.",
    });
    const converted = algorithmToProposal(algorithm);
    expect(converted.steps).toEqual(steps);
    expect(converted.unbound).toEqual([]);
  });

  it("updates a task's instruction when its step changes", () => {
    const algorithm = proposalToAlgorithm("flow", steps, "sequence");
    const next = applyPartsToAlgorithm(algorithm, [
      { id: "a1", title: "Read the diff", instruction: "Open the diff." },
      steps[1],
    ]);
    expect(next.sub_activities[0]).toMatchObject({
      name: "Read the diff",
      instruction: "Open the diff.",
    });
    expect(next.sub_activities[1]).toMatchObject({
      name: "Say hello",
      instruction: "Greet the author.",
    });
  });
});
