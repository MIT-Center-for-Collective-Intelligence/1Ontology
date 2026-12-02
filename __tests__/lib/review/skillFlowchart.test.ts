import {
  confidenceText,
  currentFlow,
  generatedFlow,
  safeHttpUrl,
  sameFlow,
  splitSkillFlowcharts,
  textList,
  unlinkedSteps,
} from "../../../src/lib/review/skillFlowchart";
import { reviewTargets } from "../../../src/lib/review/reviewTargets";
import { groupOutlineSkills } from "../../../src/lib/review/outlineSkills";

const flow = (subs: any[]): any => ({
  name: "Review",
  type: "sequential",
  sub_activities: subs,
  performance_model: "",
  advantages: "",
  disadvantages: "",
});
const doc = (over: any = {}): any => ({
  id: "skill_app_1",
  kind: "algorithm",
  appName: "app",
  nodeId: "n1",
  nodeTitle: "Review Code",
  parentId: null,
  steps: [{ id: "a", title: "Read code" }],
  flowKind: "sequence",
  rationale: "",
  source: "",
  flags: [],
  status: "pending",
  decision: null,
  skillFlowchart: { skillId: "s1", skillName: "autoreview" },
  ...over,
});

describe("skill flowcharts among the proposals", () => {
  it("keeps every one of the node and under it, and leaves the rest, other nodes' skill flowcharts too, to the family", () => {
    const own = doc({ id: "alg_app_n1", skillFlowchart: undefined });
    const child = doc({
      id: "alg_app_c1",
      nodeId: "c1",
      parentId: "n1",
      skillFlowchart: undefined,
    });
    const a = doc();
    const b = doc({
      id: "skill_app_2",
      skillFlowchart: { skillId: "s2", skillName: "another" },
    });
    const elsewhere = doc({ id: "skill_app_3", nodeId: "c1" });
    // a new activity proposed under n1: reviewed with n1's skills, not in
    // its family's steps
    const proposedHere = doc({
      id: "skill_app_4",
      nodeId: "new1",
      parentId: "n1",
    });
    const { skills, others } = splitSkillFlowcharts(
      [a, own, elsewhere, child, b, proposedHere],
      "n1",
    );
    expect(skills.map((d) => d.id)).toEqual([
      "skill_app_2",
      "skill_app_1",
      "skill_app_4",
    ]);
    expect(others.map((d) => d.id)).toEqual([
      "alg_app_n1",
      "skill_app_3",
      "alg_app_c1",
    ]);
  });

  it("links over http(s) only", () => {
    expect(safeHttpUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHttpUrl(" http://example.com ")).toBe("http://example.com/");
    for (const bad of [
      "javascript:alert(1)",
      " JaVaScRiPt:alert(1)",
      "java\nscript:alert(1)",
      "data:text/html,<b>x</b>",
      "file:///etc/passwd",
      "//example.com",
      "example.com",
      "",
      undefined,
      null,
      { href: "https://example.com" },
    ])
      expect(safeHttpUrl(bad)).toBeNull();
  });

  it("reads lists and confidences however they were written", () => {
    expect(textList(["a", " b ", "", null, 3, {}])).toEqual(["a", "b", "3"]);
    expect(textList("one")).toEqual(["one"]);
    expect(textList(undefined)).toEqual([]);
    expect(confidenceText(0.824)).toBe("82%");
    expect(confidenceText(4)).toBe("4");
    expect(confidenceText("high")).toBe("high");
    expect(confidenceText(undefined)).toBeNull();
  });

  it("compares whole trees, unlinked steps included, in any key order", () => {
    const a = flow([
      { id: "S1", name: "Read code", type: "task", partId: "a" },
      { id: "S2", name: "Say hello", type: "task" },
    ]);
    const reordered = flow([
      { partId: "a", type: "task", name: "Read code", id: "S1" },
      { type: "task", id: "S2", name: "Say hello", partId: undefined },
    ]);
    const renamed = flow([
      a.sub_activities[0],
      { ...a.sub_activities[1], name: "Say goodbye" },
    ]);
    expect(sameFlow(a, reordered)).toBe(true);
    expect(sameFlow(a, renamed)).toBe(false);
  });

  it("names the steps that are not linked to an activity", () => {
    expect(
      unlinkedSteps(
        flow([
          { id: "S1", name: "Read code", type: "task", partId: "a" },
          {
            id: "L1",
            name: "Loop",
            type: "loop",
            sub_activities: [{ id: "S2", name: "Say hello", type: "task" }],
          },
        ]),
      ),
    ).toEqual(["Say hello"]);
  });

  it("shows the decided flow, and the generated one until then", () => {
    const made = flow([{ id: "S1", name: "Read", type: "task", partId: "a" }]);
    const edited = flow([{ id: "S1", name: "Skim", type: "task" }]);
    expect(currentFlow(doc({ algorithm: made }))).toBe(made);
    const decided = doc({
      algorithm: made,
      status: "edited",
      decision: { outcome: "edited", algorithm: edited },
    });
    expect(currentFlow(decided)).toBe(edited);
    expect(generatedFlow(decided)).toBe(made);
    // no tree: built from the steps
    expect(generatedFlow(doc()).sub_activities).toEqual([
      { id: "S1", name: "Read code", type: "task", partId: "a" },
    ]);
  });
});

describe("review targets", () => {
  it("lists a null-parent node itself, with every flowchart on it", () => {
    expect(
      reviewTargets([
        doc(),
        doc({ id: "skill_app_2", status: "accepted" }),
        doc({ id: "skill_app_3", nodeId: "n2", nodeTitle: "Other Work" }),
        doc({ nodeId: "c1", parentId: "fam", skillFlowchart: undefined }),
      ]),
    ).toEqual([
      { id: "n1", proposals: 2, pending: 1, skills: ["Review Code"] },
      { id: "n2", proposals: 1, pending: 1, skills: ["Other Work"] },
      { id: "fam", proposals: 1, pending: 1, skills: [] },
    ]);
  });

  it("names a skill by its activity's title, else by its own", () => {
    const skills = (over: any) => reviewTargets([doc(over)])[0].skills;
    expect(skills({ nodeTitle: "Conduct digital forensics" })).toEqual([
      "Conduct digital forensics",
    ]);
    expect(
      skills({
        nodeTitle: " ",
        skillFlowchart: { skillName: "autoreview", skillTitle: "Auto Review" },
      }),
    ).toEqual(["Auto Review"]);
    expect(skills({ nodeTitle: undefined })).toEqual(["autoreview"]);
  });
});

describe("the skills the outline lists", () => {
  it("lists a skill under its activity, and a new activity under its parent with its skills", () => {
    const { byNode, newByParent } = groupOutlineSkills([
      { nodeId: "n1", name: "autoreview", title: null },
      { nodeId: "n1", name: "autoreview", title: null },
      {
        nodeId: "new1",
        name: "pentest-forensics",
        title: null,
        parentId: "evidence",
        nodeTitle: " Conduct digital forensics ",
        isNew: true,
      },
      {
        nodeId: "new1",
        name: "dfir",
        title: "DFIR",
        parentId: "evidence",
        nodeTitle: "Conduct digital forensics",
        isNew: true,
      },
      {
        nodeId: "new0",
        name: "triage",
        title: null,
        parentId: "evidence",
        nodeTitle: "",
        isNew: true,
      },
      // an existing activity filed under a parent stays under itself
      { nodeId: "c1", name: "other", title: null, parentId: "p", isNew: false },
    ]);
    expect([...byNode]).toEqual([
      ["n1", [{ name: "autoreview", title: null }]],
      ["c1", [{ name: "other", title: null }]],
    ]);
    expect(newByParent.get("evidence")).toEqual([
      {
        nodeId: "new1",
        title: "Conduct digital forensics",
        // titled by the activity, even over a skill's own title
        skills: [
          { name: "pentest-forensics", title: "Conduct digital forensics" },
          { name: "dfir", title: "Conduct digital forensics" },
        ],
      },
      // no title: named by its id, and its skill by its own name
      {
        nodeId: "new0",
        title: "new0",
        skills: [{ name: "triage", title: null }],
      },
    ]);
  });
});
