/**
 * @jest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";

import SkillFlowcharts from "../../../src/components/Review/SkillFlowcharts";

jest.mock("../../../src/lib/utils/Post", () => ({ Post: jest.fn() }));
// react-markdown is ESM-only, which this Jest setup cannot load: a stand-in
// that shows the Markdown it is given.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: any) => <div data-testid="markdown">{children}</div>,
}));
jest.mock("@xyflow/react", () => ({
  ReactFlowProvider: ({ children }: any) => <>{children}</>,
}));
// The canvas measures itself, which jsdom cannot do.
jest.mock("../../../src/components/NodBody/AlgorithmFlowVisualizer", () => ({
  __esModule: true,
  default: ({ algorithm, editing, maxHeight, miniMap, onTaskSelect }: any) => {
    const tasks: any[] = [];
    const walk = (a: any) => {
      if (a.type === "task") tasks.push(a);
      (a.sub_activities || []).forEach(walk);
    };
    walk(algorithm);
    return (
      <div
        data-testid="canvas"
        data-editing={String(!!editing)}
        data-max-height={maxHeight}
        data-mini-map={String(miniMap)}
      >
        {!editing &&
          tasks.map((task) => (
            <button
              key={task.id}
              type="button"
              onClick={() => onTaskSelect?.(task)}
            >
              {task.name}
            </button>
          ))}
      </div>
    );
  },
}));

const SKILL_MD = [
  "---",
  "name: autoreview",
  "description: Reviews pull requests.",
  "license: MIT",
  "metadata:",
  "  author: octo",
  '  version: "2.1"',
  "---",
  "",
  "# Autoreview",
  "",
  "Body text.",
].join("\n");

const skillDoc = (over: any = {}, skill: any = {}): any => ({
  id: "skill_app_1",
  kind: "algorithm",
  appName: "app",
  nodeId: "node",
  nodeTitle: "Review Code",
  parentId: null,
  steps: [{ id: "a1", title: "Read code" }],
  flowKind: "sequence",
  flowNote: "",
  rationale: "It reviews code.",
  source: "SkillsMP skill by octo · https://github.com/octo/skills",
  flags: [{ t: "truncated input", k: "warn" }],
  status: "pending",
  decision: null,
  algorithm: {
    name: "flow",
    type: "sequential",
    sub_activities: [
      { id: "S1", name: "Read code", type: "task", partId: "a1" },
      { id: "S2", name: "Say hello", type: "task" },
      { id: "S3", name: "Wave", type: "task" },
    ],
    performance_model: "",
  },
  skillFlowchart: {
    skillId: "s1",
    skillName: "autoreview",
    skillTitle: "Auto Review",
    author: "octo",
    sourceUrl: "https://github.com/octo/skills/blob/main/autoreview/SKILL.md",
    stars: 1234,
    confidence: 0.82,
    profile: { inputs: ["a diff"], outputs: ["comments"] },
    parent: { id: "gen", title: "Review Work" },
    ...skill,
  },
  ...over,
});

const show = (doc = skillDoc()) =>
  render(
    <SkillFlowcharts
      proposals={[doc]}
      appName="app"
      user={{ uname: "ana" } as any}
      dark
      partOptionsFor={() => []}
      activityOf={() => ({ title: "Review Code", isNew: true })}
    />,
  );

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true, text: async () => SKILL_MD });
  (global as any).fetch = fetchMock;
});

describe("the AI-skill flowchart", () => {
  it("shows the SKILL.md's front matter as a lead and tags, not as text", async () => {
    show();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://raw.githubusercontent.com/octo/skills/main/autoreview/SKILL.md",
      expect.anything(),
    );
    expect(
      await screen.findByText("Reviews pull requests."),
    ).toBeInTheDocument();
    const description = screen
      .getByRole("heading", { name: "Description" })
      .closest("section")!;
    expect(within(description).getByText("MIT")).toBeInTheDocument();
    expect(within(description).getByText("v2.1")).toBeInTheDocument();
    const md = screen.getByTestId("markdown");
    expect(md).toHaveTextContent("# Autoreview");
    expect(md).not.toHaveTextContent("name: autoreview");
  });

  it("groups where it goes and why in one panel", async () => {
    show();
    const placement = screen
      .getByRole("heading", { name: "Placement" })
      .closest("section")!;
    expect(placement).toHaveTextContent("Placed under Review Work");
    expect(placement).toHaveTextContent("Placement confidence 82%");
    expect(within(placement).getByRole("meter")).toHaveAttribute(
      "aria-valuenow",
      "82",
    );
    expect(placement).toHaveTextContent("It reviews code.");
    // the address in the source is a link; the rest stays text
    const link = within(placement).getByRole("link", {
      name: "https://github.com/octo/skills",
    });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await screen.findByText("Reviews pull requests.");
  });

  it("draws the flow large, says which steps are not linked, and edits from its header", async () => {
    show();
    const flow = screen
      .getByRole("heading", { name: "FlowChart" })
      .closest("section")!;
    const canvas = within(flow).getByTestId("canvas");
    expect(canvas).toHaveAttribute("data-max-height", "1500");
    expect(canvas).toHaveAttribute("data-mini-map", "false");
    expect(flow).toHaveTextContent("2 steps not linked to an activity");

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(within(flow).getByTestId("canvas")).toHaveAttribute(
      "data-editing",
      "true",
    );
    expect(
      within(flow).getByRole("button", { name: "Save and accept" }),
    ).toBeInTheDocument();
    // the answer is given from the flow while it is edited
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    fireEvent.click(within(flow).getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    await screen.findByText("Reviews pull requests.");
  });

  it("shows the answer once given, and can take it back", async () => {
    show();
    expect(screen.getByText("1 to review")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(screen.getByTestId("skill-status")).toHaveTextContent("Accepted");
    expect(screen.getByText("reviewed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("button", { name: "Accept" })).toBeInTheDocument();
    await screen.findByText("Reviews pull requests.");
  });

  it("has a way out when it is open on its own page, and asks first if an answer is not saved", async () => {
    const onExit = jest.fn();
    const confirm = jest.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <SkillFlowcharts
        proposals={[skillDoc()]}
        appName="app"
        user={{ uname: "ana" } as any}
        dark
        partOptionsFor={() => []}
        exit={{ label: "Back to Design Interface", onExit }}
      />,
    );
    const back = screen.getByRole("button", {
      name: "Back to Design Interface",
    });
    fireEvent.click(back);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();

    // an answer given but not saved: leaving is asked about, and can be called off
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.click(back);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    confirm.mockReturnValue(true);
    fireEvent.click(back);
    expect(onExit).toHaveBeenCalledTimes(2);
    confirm.mockRestore();
    await screen.findByText("Reviews pull requests.");
  });

  it("has no way out where none is given (inside a node's review)", async () => {
    show();
    expect(screen.queryByRole("button", { name: /Back to|Close/ })).toBeNull();
    await screen.findByText("Reviews pull requests.");
  });

  it("opens a branch's instruction and approves the flow even when its activity match is unresolved", async () => {
    const doc = skillDoc();
    doc.algorithm.sub_activities[1].instruction =
      "Ask the author for a summary of the change.\nKeep the reply short.";
    show(doc);
    fireEvent.click(await screen.findByRole("button", { name: "Say hello" }));
    const step = screen
      .getByRole("heading", { name: "Step instruction" })
      .closest("section")!;
    expect(within(step).getByTestId("step-instruction")).toHaveTextContent(
      "Ask the author for a summary of the change.",
    );
    expect(within(step).getByTestId("activity-match")).toHaveTextContent(
      "Activity match unresolved",
    );
    expect(step).toHaveTextContent("You can still approve the flow");
    expect(
      screen.getByText("2 steps not linked to an activity"),
    ).toBeInTheDocument();
    fireEvent.click(within(step).getByRole("button", { name: "Approve flow" }));
    expect(screen.getByTestId("skill-status")).toHaveTextContent("Accepted");
    expect(
      screen.queryByRole("heading", { name: "Step instruction" }),
    ).not.toBeInTheDocument();
    await screen.findByText("Reviews pull requests.");
  });

  it("says so when the SKILL.md cannot be loaded", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });
    show();
    expect(
      await screen.findByText("The skill's SKILL.md could not be loaded."),
    ).toBeInTheDocument();
  });
});
