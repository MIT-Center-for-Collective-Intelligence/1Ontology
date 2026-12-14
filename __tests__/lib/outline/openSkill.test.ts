import {
  OutlineRow,
  placeOpenSkill,
} from "../../../src/lib/outline/openSkill";

const row = (id: string, nodeId: string, over: Partial<OutlineRow> = {}) =>
  ({ id, nodeId, name: nodeId, nodeType: "activity", children: [], ...over }) as OutlineRow;

const skill = {
  id: "skill_app_1",
  title: "(AI skill) vercel-react-best-practices",
  parentId: "service",
};

// The path the page loads for the skill's temporary node: down to the parent
// its proposal names, with the temporary node itself as the path's last row.
const pathTree = (): OutlineRow[] => [
  row("act", "act", {
    children: [
      row("act-service", "service", {
        children: [
          row("act-service-maintain", "maintain"),
          row("act-service-skill_app_1", "skill_app_1", {
            name: "(AI skill) vercel-react-best-practices",
          }),
        ],
      }),
      row("act-transfer", "transfer"),
    ],
  }),
];

const ids = (rows: OutlineRow[]): string[] =>
  rows.flatMap((r) => [r.id, ...ids((r.children as OutlineRow[]) || [])]);

describe("the open AI skill in the outline", () => {
  it("is one row, under the parent its proposal names, after its siblings", () => {
    const out = placeOpenSkill(pathTree(), skill);
    const service = (out[0].children as OutlineRow[])[0];
    expect((service.children as OutlineRow[]).map((r) => r.id)).toEqual([
      "act-service-maintain",
      "act-service::skill:skill_app_1",
    ]);
    expect((service.children as OutlineRow[])[1]).toMatchObject({
      nodeId: "skill_app_1",
      name: "(AI skill) vercel-react-best-practices",
      skillRow: true,
    });
    // the path's own row for it is gone: it is shown once
    expect(ids(out).filter((id) => id.includes("skill_app_1"))).toEqual([
      "act-service::skill:skill_app_1",
    ]);
  });

  it("drops an [unclassified] row the page made only to hold it", () => {
    const tree = [
      row("act", "act", {
        children: [
          row("act-service", "service"),
          row("act-unclassified", "act", {
            name: "[unclassified]",
            category: true,
            children: [row("act-unclassified-skill_app_1", "skill_app_1")],
          }),
        ],
      }),
    ];
    expect(ids(placeOpenSkill(tree, skill))).toEqual([
      "act",
      "act-service",
      "act-service::skill:skill_app_1",
    ]);
  });

  it("keeps a category that still has nodes in it", () => {
    const tree = [
      row("act", "act", {
        children: [
          row("act-how", "act", {
            name: "[Act how?]",
            category: true,
            children: [row("act-how-service", "service")],
          }),
        ],
      }),
    ];
    expect(ids(placeOpenSkill(tree, skill))).toEqual([
      "act",
      "act-how",
      "act-how-service",
      "act-how-service::skill:skill_app_1",
    ]);
  });

  it("adds nothing when no skill is open, and hides skills stored as nodes", () => {
    const tree = [
      row("act", "act", {
        children: [
          row("act-service", "service"),
          row("act-old", "old", { name: "(AI skill) left over" }),
        ],
      }),
    ];
    expect(ids(placeOpenSkill(tree, null))).toEqual(["act", "act-service"]);
  });
});
