/**
 * @jest-environment jsdom
 */
import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom";

import ProposalReview from "../../../src/components/Review/ProposalReview";
import ProposalList from "../../../src/components/Review/ProposalList";
import { Post } from "../../../src/lib/utils/Post";

jest.mock("../../../src/lib/utils/Post", () => ({ Post: jest.fn() }));
// The store's listener on the proposals: each one the list opens is kept,
// so a test can send it a snapshot or refuse it.
const mockListeners: { next: () => void; error: (e: Error) => void }[] = [];
jest.mock("firebase/firestore", () => ({
  ...jest.requireActual("firebase/firestore"),
  getFirestore: () => ({}),
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  onSnapshot: (_q: unknown, next: () => void, error: (e: Error) => void) => {
    mockListeners.push({ next, error });
    return () => {};
  },
}));
// The canvas measures itself, which jsdom cannot do: a stand-in that lists
// the steps and can rename the last one, as an edit would.
jest.mock("../../../src/components/NodBody/AlgorithmFlowVisualizer", () => ({
  __esModule: true,
  default: ({ algorithm, editing, onChange }: any) => {
    const names: string[] = [];
    const walk = (a: any) => {
      if (a.type === "task") names.push(a.name);
      (a.sub_activities || []).forEach(walk);
    };
    walk(algorithm);
    return (
      <div data-testid="canvas" data-editing={String(!!editing)}>
        <span data-testid="model">{algorithm.performance_model}</span>
        {names.map((n) => (
          <span key={n}>{n}</span>
        ))}
        {onChange && (
          <button
            onClick={() =>
              onChange({
                ...algorithm,
                sub_activities: algorithm.sub_activities.map(
                  (a: any, i: number, all: any[]) =>
                    i === all.length - 1 ? { ...a, name: "Renamed" } : a,
                ),
              })
            }
          >
            rename last
          </button>
        )}
      </div>
    );
  },
}));
jest.mock("../../../src/components/Review/AlignedFlows", () => ({
  __esModule: true,
  default: ({ rows, renderActions }: any) => (
    <div data-testid="family-table">
      {rows.map((r: any) => (
        <div key={r.id}>
          {r.title}
          {renderActions(r)}
        </div>
      ))}
    </div>
  ),
}));
jest.mock("../../../src/components/Review/PlacePanel", () => ({
  __esModule: true,
  default: () => null,
  underOf: (p: any) =>
    p?.decision && Array.isArray(p.decision.under) ? p.decision.under : null,
}));
jest.mock("../../../src/components/Review/PartsEditor", () => ({
  __esModule: true,
  default: () => <div data-testid="parts-editor" />,
}));
jest.mock("../../../src/components/Review/InfluenceList", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../src/components/Review/FlowTrack", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("../../../src/components/SearchBox/SearchBox", () => ({
  SearchBox: () => null,
}));
jest.mock(
  "../../../src/components/OntologyComponents/ExpandSearchResult",
  () => ({ __esModule: true, default: () => null }),
);
jest.mock(
  "../../../src/components/StructuredProperty/InheritedPartsViewer",
  () => ({ __esModule: true, default: () => null }),
);

const post = Post as jest.Mock;
const APP = "final-hierarchy-with-o*net";

const algorithm = (tasks: [string, string?][]): any => ({
  name: "flow",
  type: "sequential",
  sub_activities: tasks.map(([name, partId], i) => ({
    id: `S${i + 1}`,
    name,
    type: "task",
    ...(partId ? { partId } : {}),
  })),
  performance_model: "![x](https://tracker.example/p.png)",
  advantages: "",
  disadvantages: "",
});
const skillDoc = (over: any = {}, skill: any = {}): any => ({
  id: `skill_${APP}_1`,
  kind: "algorithm",
  appName: APP,
  nodeId: "node",
  nodeTitle: "Review Code",
  parentId: null,
  // shorter than the flowchart's tasks on purpose
  steps: [{ id: "a1", title: "Read code" }],
  flowKind: "conditional",
  flowNote: "",
  rationale: "It reviews <b>code</b>.",
  source: "autoreview, example.com",
  flags: [{ t: "truncated input", k: "warn" }],
  status: "pending",
  decision: null,
  algorithm: algorithm([["Read code", "a1"], ["Say hello"], ["Wave"]]),
  skillFlowchart: {
    skillId: "s1",
    skillName: "autoreview",
    author: "octo",
    sourceUrl: "https://example.com/autoreview",
    stars: 1234,
    algorithmId: "x",
    instructionsHash: "h",
    contentHash: "h",
    confidence: 0.82,
    profile: {
      inputs: ["a diff"],
      outputs: ["comments"],
      toolsAndSkills: ["git"],
      expectedBehaviors: ["Never push"],
    },
    mermaid: "graph TD",
    parent: { id: "gen", title: "Review Work" },
    unboundSteps: 2,
    generatedAt: "2026-11-24",
    ...skill,
  },
  ...over,
});
const familyDoc = (nodeId: string, over: any = {}): any => ({
  id: `alg_${APP}_${nodeId}`,
  kind: "algorithm",
  appName: APP,
  nodeId,
  nodeTitle: nodeId,
  parentId: "node",
  steps: [{ id: "a1", title: "Read code" }],
  flowKind: "sequence",
  rationale: "",
  source: "",
  flags: [],
  status: "pending",
  decision: null,
  algorithm: algorithm([["Read code", "a1"]]),
  ...over,
});
const node = (id: string, title: string, kids: string[] = []): any => ({
  id,
  title,
  nodeType: "activity",
  generalizations: [],
  specializations: [
    { collectionName: "main", nodes: kids.map((k) => ({ id: k })) },
  ],
});

/** Answers the API from `store`, writing what is saved back to it. */
const serve = (store: any[]) =>
  post.mockImplementation(async (_url: string, body: any) => {
    if (body.action === "list")
      return {
        proposals: store.filter(
          (d) =>
            body.nodeIds.includes(d.nodeId) ||
            (!!body.parentId && d.parentId === body.parentId),
        ),
      };
    if (body.action === "save") {
      for (const c of body.changes) {
        const d = store.find((x) => x.id === c.proposalId);
        const sent = JSON.parse(JSON.stringify(c));
        d.status = c.outcome ?? "pending";
        d.decision = c.outcome ? sent : null;
      }
      return { ok: true };
    }
    if (body.action === "propose")
      return { ok: true, proposal: familyDoc("node", { parentId: null }) };
    if (body.action === "targets") return { nodes: [] };
    throw new Error(`unexpected ${body.action}`);
  });
const calls = (action: string) =>
  post.mock.calls.map((c) => c[1]).filter((b) => b.action === action);

const open = async (store: any[], kids = ["k1", "k2"]) => {
  serve(store);
  const all: any = {
    node: node("node", "Review Code", kids),
    k1: node("k1", "Task one"),
    k2: node("k2", "Task two"),
  };
  const view = render(
    <ProposalReview
      currentVisibleNode={all.node}
      relatedNodes={all}
      fetchNode={async () => null}
      navigateToNode={() => {}}
      searchWithFuse={() => []}
      appName={APP}
      user={{ uname: "me" } as any}
    />,
  );
  await waitFor(() =>
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument(),
  );
  return view;
};
const button = (name: string | RegExp, within_?: HTMLElement) =>
  (within_ ? within(within_) : screen).getByRole("button", { name });

beforeEach(() => {
  post.mockReset();
  window.localStorage.clear();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("skill flowcharts on a node with O*NET children", () => {
  it("shows the flowchart and its context, and no empty family", async () => {
    await open([skillDoc()]);
    const section = screen.getByTestId("skill-flowcharts");
    expect(section).toHaveTextContent("1 to review");
    expect(screen.queryByTestId("family-table")).not.toBeInTheDocument();
    expect(screen.queryByTestId("review-intro")).not.toBeInTheDocument();

    const link = screen.getByRole("link", { name: /Review Code/ });
    expect(link).toHaveAttribute("href", "https://example.com/autoreview");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(section).toHaveTextContent("by octo");
    expect(section).toHaveTextContent((1234).toLocaleString());
    expect(section).toHaveTextContent("Placed under Review Work");
    expect(section).toHaveTextContent("Placement confidence 82%");
    expect(section).toHaveTextContent("truncated input");
    expect(section).toHaveTextContent("Source: autoreview, example.com");
    // untrusted text stays text
    expect(section).toHaveTextContent("It reviews <b>code</b>.");
    expect(section.querySelector("b, img")).toBeNull();

    expect(screen.queryByText("Never push")).not.toBeInTheDocument();
    fireEvent.click(button("Skill profile"));
    for (const t of ["a diff", "comments", "git", "Never push"])
      expect(screen.getByText(t)).toBeInTheDocument();
  });

  it("names the skill by its activity's title, with its catalog name beside it", async () => {
    await open([skillDoc({}, { skillTitle: "Auto Review" })]);
    const section = screen.getByTestId("skill-flowcharts");
    expect(
      screen.getByRole("link", { name: /Review Code/ }),
    ).toBeInTheDocument();
    expect(section).toHaveTextContent("autoreview by octo");
    expect(section).not.toHaveTextContent("Auto Review");
  });

  it("names the skill by its own title when the proposal has no activity title", async () => {
    await open([skillDoc({ nodeTitle: "" }, { skillTitle: "Auto Review" })]);
    expect(
      screen.getByRole("link", { name: /Auto Review/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("skill-flowcharts")).toHaveTextContent(
      "autoreview by octo",
    );
  });

  it("does not link anything but http(s)", async () => {
    await open([skillDoc({}, { sourceUrl: "javascript:alert(1)" })]);
    expect(screen.getByText("Review Code")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("copes with the optional fields missing", async () => {
    await open([
      skillDoc(
        { rationale: undefined, source: undefined, flags: undefined },
        {
          author: undefined,
          stars: undefined,
          sourceUrl: undefined,
          parent: undefined,
          profile: undefined,
          confidence: undefined,
        },
      ),
    ]);
    const section = screen.getByTestId("skill-flowcharts");
    expect(section).toHaveTextContent("autoreview");
    expect(section).not.toHaveTextContent("Placed under");
    fireEvent.click(button("Reject"));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("draws unlinked steps by name and only reads until asked", async () => {
    await open([skillDoc()]);
    const canvas = screen.getByTestId("canvas");
    expect(canvas).toHaveAttribute("data-editing", "false");
    expect(within(canvas).getByText("Say hello")).toBeInTheDocument();
    // the performance model is text, not the canvas's Markdown
    expect(screen.getByTestId("model")).toBeEmptyDOMElement();
    expect(
      screen.getByText("2 steps not linked to an activity"),
    ).toBeInTheDocument();
    // nothing to save, nothing proposed
    expect(screen.queryByTestId("save-bar")).not.toBeInTheDocument();
    expect(post.mock.calls.map((c) => c[1].action)).toEqual(["list"]);
  });

  it("uses the flow editor even where this browser reviews parts", async () => {
    window.localStorage.setItem("review.focus", "parts");
    await open([skillDoc()]);
    fireEvent.click(button("Edit"));
    expect(screen.queryByTestId("parts-editor")).not.toBeInTheDocument();
    expect(screen.getByTestId("canvas")).toHaveAttribute(
      "data-editing",
      "true",
    );
    // the header's Accept would drop the draft
    expect(
      screen.queryByRole("button", { name: "Accept" }),
    ).not.toBeInTheDocument();
  });

  it("accepts, keeps it over a reload, and undoes it", async () => {
    const store = [skillDoc()];
    const first = await open(store);
    fireEvent.click(button("Accept"));
    expect(calls("save")).toHaveLength(0);
    fireEvent.click(button("Save changes"));
    await waitFor(() =>
      expect(screen.queryByTestId("save-bar")).not.toBeInTheDocument(),
    );
    expect(calls("save")[0].changes).toEqual([
      expect.objectContaining({
        proposalId: `skill_${APP}_1`,
        outcome: "accepted",
        steps: undefined,
        algorithm: undefined,
      }),
    ]);
    first.unmount();
    await open(store);
    expect(screen.getByTestId("skill-status")).toHaveTextContent("Accepted");
    fireEvent.click(button("Undo"));
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(calls("save")).toHaveLength(2));
    expect(calls("save")[1].changes[0].outcome).toBeNull();
    expect(store[0].status).toBe("pending");
  });

  it("records an edit to an unlinked step as an edit", async () => {
    await open([skillDoc()]);
    fireEvent.click(button("Edit"));
    fireEvent.click(button("rename last"));
    fireEvent.click(button("Save and accept"));
    expect(screen.getByTestId("skill-status")).toHaveTextContent("Edited");
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(calls("save")).toHaveLength(1));
    const [c] = calls("save")[0].changes;
    expect(c.outcome).toBe("edited");
    expect(c.steps).toEqual([{ id: "a1", title: "Read code" }]);
    expect(c.algorithm.sub_activities[2].name).toBe("Renamed");
    // the canvas never saw it, and it was not lost
    expect(c.algorithm.performance_model).toBe(
      "![x](https://tracker.example/p.png)",
    );
  });

  it("records an untouched flow as accepted, whatever its flowKind", async () => {
    await open([skillDoc()]);
    fireEvent.click(button("Edit"));
    fireEvent.click(button("Save and accept"));
    expect(screen.getByTestId("skill-status")).toHaveTextContent("Accepted");
  });

  it("rejects as not belonging under the skill's own parent", async () => {
    await open([skillDoc()]);
    fireEvent.click(button("Reject"));
    fireEvent.click(
      screen.getByLabelText("It does not belong under Review Work"),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Reject" })[0]);
    expect(screen.getByTestId("skill-status")).toHaveTextContent("Rejected");
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(calls("save")).toHaveLength(1));
    expect(calls("save")[0].changes[0]).toMatchObject({
      proposalId: `skill_${APP}_1`,
      outcome: "rejected",
      doesNotBelong: true,
    });
  });

  it("keeps every skill on the node and decides each by its id", async () => {
    const store = [
      skillDoc(),
      skillDoc(
        {
          id: `skill_${APP}_2`,
          algorithm: algorithm([["Second flow"]]),
        },
        { skillName: "beta-review" },
      ),
    ];
    await open(store);
    const tabs = screen.getAllByRole("tab");
    // both are for this node: told apart by their catalog names
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Review Code (autoreview)",
      "Review Code (beta-review)",
    ]);
    // a draft outlasts a look at the other tab
    fireEvent.click(button("Edit"));
    fireEvent.click(button("rename last"));
    fireEvent.click(tabs[1]);
    expect(screen.getByText("Second flow")).toBeVisible();
    fireEvent.click(button("Accept"));
    fireEvent.click(tabs[0]);
    expect(screen.getByText("Renamed")).toBeInTheDocument();
    fireEvent.click(button("Save changes"));
    await waitFor(() => expect(calls("save")).toHaveLength(1));
    expect(
      calls("save")[0].changes.map((c: any) => [c.proposalId, c.outcome]),
    ).toEqual([[`skill_${APP}_2`, "accepted"]]);
    expect(store.map((d) => d.status)).toEqual(["pending", "accepted"]);
  });

  it("keeps the changes when a save fails", async () => {
    await open([skillDoc()]);
    fireEvent.click(button("Accept"));
    post.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(button("Save changes"));
    expect(
      await screen.findByText("Couldn't save. Try again."),
    ).toBeInTheDocument();
    expect(button("Save changes")).toBeEnabled();
  });
});

describe("beside a family review", () => {
  it("shows both, and neither counts for the other", async () => {
    await open([skillDoc(), familyDoc("k1"), familyDoc("k2")]);
    expect(screen.getByTestId("skill-flowcharts")).toBeInTheDocument();
    expect(screen.getByTestId("family-table")).toBeInTheDocument();
    fireEvent.click(button("Accept"));
    const bars = screen.getAllByTestId("save-bar");
    fireEvent.click(button("Save changes", bars[0]));
    await waitFor(() => expect(calls("save")).toHaveLength(1));
    expect(calls("save")[0].changes.map((c: any) => c.proposalId)).toEqual([
      `skill_${APP}_1`,
    ]);
  });

  it("still proposes the generalization: a skill is not one", async () => {
    const accepted = { status: "accepted", decision: { outcome: "accepted" } };
    await open([
      skillDoc(),
      familyDoc("k1", accepted),
      familyDoc("k2", accepted),
    ]);
    await waitFor(() => expect(calls("propose")).toHaveLength(1));
    expect(calls("propose")[0].from).toEqual(["k1", "k2"]);
    expect(screen.getByTestId("skill-flowcharts")).toHaveTextContent(
      "1 to review",
    );
  });

  it("does not take a child's skill flowchart for its proposal", async () => {
    await open([
      familyDoc("k1"),
      skillDoc({ id: `skill_${APP}_9`, nodeId: "k2" }),
    ]);
    expect(screen.queryByTestId("skill-flowcharts")).not.toBeInTheDocument();
    // one answerable row, the other child has no proposal
    expect(screen.getAllByRole("button", { name: /Yes/ })).toHaveLength(1);
  });

  it("reviews a skill's proposed new activity with the skills, not as a specialization", async () => {
    await open([
      familyDoc("k1"),
      skillDoc({
        id: `skill_${APP}_9`,
        nodeId: "new1",
        nodeTitle: "Brand new activity",
        parentId: "node",
      }),
    ]);
    expect(
      screen.getByRole("link", { name: /Brand new activity/ }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("skill-activity")).toHaveTextContent(
      /^New activity, not in the ontology yet$/,
    );
    expect(screen.getByTestId("family-table")).not.toHaveTextContent(
      "Brand new activity",
    );
    // only k1 is answered in the steps
    expect(screen.getAllByRole("button", { name: /Yes/ })).toHaveLength(1);
  });

  it("reviews a child's skill flowchart filed under this node with the skills", async () => {
    await open([
      familyDoc("k1"),
      skillDoc({ id: `skill_${APP}_9`, nodeId: "k2", parentId: "node" }),
    ]);
    expect(screen.getByTestId("skill-activity")).toHaveTextContent("Task two");
    expect(screen.getByTestId("skill-activity")).not.toHaveTextContent(
      "New activity",
    );
    expect(screen.getAllByRole("button", { name: /Yes/ })).toHaveLength(1);
  });

  it("is as it was without skill flowcharts", async () => {
    await open([familyDoc("k1"), familyDoc("k2")]);
    expect(screen.queryByTestId("skill-flowcharts")).not.toBeInTheDocument();
    expect(screen.getByTestId("review-intro")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Yes/ })).toHaveLength(2);
  });

  it("saves the skill alone with the keyboard", async () => {
    await open([skillDoc(), familyDoc("k1"), familyDoc("k2")]);
    fireEvent.click(button("Accept"));
    await act(async () => {
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    });
    expect(
      calls("save").map((b) => b.changes.map((c: any) => c.proposalId)),
    ).toEqual([[`skill_${APP}_1`]]);
  });
});

describe("only a skill's proposed new activity under the node", () => {
  it("shows the skill review, not the three steps", async () => {
    await open([
      skillDoc({
        nodeId: "new1",
        nodeTitle: "Assess Workload",
        parentId: "node",
      }),
    ]);
    const section = screen.getByTestId("skill-flowcharts");
    expect(section).toHaveTextContent("1 to review");
    expect(
      screen.getByRole("link", { name: /Assess Workload/ }),
    ).toBeInTheDocument();
    expect(section).toHaveTextContent("autoreview by octo");
    expect(screen.getByTestId("skill-activity")).toHaveTextContent(
      /^New activity, not in the ontology yet$/,
    );
    expect(screen.queryByTestId("family-table")).not.toBeInTheDocument();
    expect(screen.queryByTestId("review-intro")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Review specialization flows"),
    ).not.toBeInTheDocument();
    // no answer is set for the reviewer: it waits for Accept or Reject
    expect(screen.queryByTestId("skill-status")).not.toBeInTheDocument();
  });
});

describe("a node's own proposal and no family to review", () => {
  it("shows it on its own card, below the node's skill flowcharts", async () => {
    await open([skillDoc(), familyDoc("node", { parentId: null })]);
    expect(screen.getByText("Flow Chart Proposal")).toBeInTheDocument();
    expect(screen.getByTestId("skill-flowcharts")).toBeInTheDocument();
    expect(screen.queryByTestId("family-table")).not.toBeInTheDocument();
  });
});

describe("a node with nothing to review", () => {
  it("says so", async () => {
    await open([]);
    expect(screen.getByTestId("no-proposals")).toBeInTheDocument();
  });
});

describe("the sidebar's list", () => {
  it("counts again once a review is saved", async () => {
    const store = [skillDoc()];
    const row = { id: "node", title: "Review Code", proposals: 1 };
    await open(store);
    const answer = post.getMockImplementation()!;
    post.mockImplementation(async (url: string, body: any) =>
      body.action === "targets"
        ? {
            nodes: [
              {
                ...row,
                pending: store.filter((d) => d.status === "pending").length,
              },
            ],
          }
        : answer(url, body),
    );
    render(<ProposalList appName={APP} onOpen={() => {}} dark={false} />);
    const list = screen.getByTestId("proposal-list");
    expect(
      await within(list).findByText("1 proposal to review"),
    ).toBeInTheDocument();
    fireEvent.click(button("Accept"));
    fireEvent.click(button("Save changes"));
    expect(
      await within(list).findByText("1 proposal, all reviewed"),
    ).toBeInTheDocument();
  });

  // The list as the targets action answers it, from `rows`.
  const serveTargets = (rows: any[]) =>
    post.mockImplementation(async (_url: string, body: any) => {
      if (body.action === "targets")
        return { nodes: rows.map((r) => ({ ...r })) };
      throw new Error(`unexpected ${body.action}`);
    });
  const row = (id: string, title: string) => ({
    id,
    title,
    proposals: 1,
    pending: 1,
    skills: [],
  });

  it("shows a new proposal without a refresh, once for a burst of writes", async () => {
    const rows = [row("a", "Analyze Evidence")];
    serveTargets(rows);
    render(<ProposalList appName={APP} onOpen={() => {}} dark={false} />);
    const list = screen.getByTestId("proposal-list");
    expect(
      await within(list).findByText("Analyze Evidence"),
    ).toBeInTheDocument();
    const before = calls("targets").length;

    // the generator writes two proposals for a new node
    rows.push({ ...row("b", "Build Application"), proposals: 2, pending: 2 });
    const listener = mockListeners[mockListeners.length - 1];
    act(() => {
      listener.next();
      listener.next();
    });
    expect(
      await within(list).findByText("Build Application", {}, { timeout: 2000 }),
    ).toBeInTheDocument();
    expect(within(list).getByText("2 proposals to review")).toBeInTheDocument();
    expect(calls("targets")).toHaveLength(before + 1);
  });

  it("reads the list again every half minute when the store refuses to listen", async () => {
    jest.useFakeTimers();
    try {
      serveTargets([row("a", "Analyze Evidence")]);
      render(<ProposalList appName={APP} onOpen={() => {}} dark={false} />);
      await act(async () => {});
      const before = calls("targets").length;
      act(() =>
        mockListeners[mockListeners.length - 1].error(
          new Error("permission-denied"),
        ),
      );
      await act(async () => {
        jest.advanceTimersByTime(30_000);
      });
      expect(calls("targets")).toHaveLength(before + 1);
    } finally {
      jest.useRealTimers();
    }
  });
});
