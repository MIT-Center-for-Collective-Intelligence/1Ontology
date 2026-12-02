import {
  PROPOSAL_REVIEWERS,
  canOpenOntology,
  canReviewProposals,
  isRestrictedOntology,
} from "../../../src/lib/review/access";

describe("who may review proposals", () => {
  it("is these three accounts", () => {
    expect([...PROPOSAL_REVIEWERS].sort()).toEqual(
      ["1man", "ouhrac", "soethant"].sort(),
    );
    for (const uname of PROPOSAL_REVIEWERS)
      expect(canReviewProposals(uname)).toBe(true);
  });

  it("is nobody else, nor anyone signed out", () => {
    for (const uname of ["iman", "Ouhrac", "soethant ", "", null, undefined])
      expect(canReviewProposals(uname)).toBe(false);
  });
});

describe("who may open an ontology", () => {
  const AI = "final-hierarchy-and-development-copy";

  it("keeps the AI-skills ontology to the three accounts", () => {
    expect(isRestrictedOntology(AI)).toBe(true);
    for (const uname of ["1man", "ouhrac", "soethant"])
      expect(canOpenOntology(AI, uname)).toBe(true);
    for (const uname of ["iman", "OUHRAC", "", null, undefined])
      expect(canOpenOntology(AI, uname)).toBe(false);
  });

  it("leaves every other ontology open", () => {
    for (const app of [
      "final-hierarchy-and-development",
      "final-hierarchy-with-o*net",
      "constructor",
      "",
      null,
      undefined,
    ]) {
      expect(isRestrictedOntology(app)).toBe(false);
      expect(canOpenOntology(app, "someone")).toBe(true);
      expect(canOpenOntology(app, null)).toBe(true);
    }
  });
});
