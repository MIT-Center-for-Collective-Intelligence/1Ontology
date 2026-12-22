/**
 * @jest-environment jsdom
 */
import React, { useEffect, useRef, useState } from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import OutlineView from "@components/components/OntologyComponents/OutlineView";
import { TreeData } from "@components/types/INode";

// The outline with the real react-arborist, to see which rows it opens.
jest.mock("firebase/firestore", () => ({
  getFirestore: jest.fn(() => ({})),
  collection: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
}));
jest.mock("@components/lib/utils/helpers", () => ({
  recordLogs: jest.fn(),
  userHasOntologyEditAccess: () => false,
}));
jest.mock("@components/lib/utils/Post", () => ({ Post: jest.fn() }));
jest.mock("@components/components/context/AuthContext", () => ({
  useAuth: () => [{ user: null }],
}));
jest.mock("@components/components/Review/ReviewModeContext", () => ({
  openNode: jest.fn(),
  useReviewMode: () => false,
}));
jest.mock("@components/components/OntologyComponents/CopyTitleButton", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@components/components/OntologyComponents/fill-flex-parent", () => ({
  FillFlexParent: ({ children }: any) => children({ width: 300, height: 600 }),
}));

const row = (
  id: string,
  nodeId: string,
  name: string,
  children?: TreeData[],
  rest: Partial<TreeData> = {},
): TreeData => ({ id, nodeId, name, nodeType: "activity", children, ...rest });

const tree = [
  row("r", "r", "Root", [
    row("r-a", "a", "Alpha", [row("r-a-a1", "a1", "Alpha one")]),
    row("r-b", "b", "Beta"),
  ]),
];

let lastSet: Set<string> = new Set();
const Page = ({
  rows = tree,
  initial,
  onOpen,
  openNode = null,
  onRefresh,
}: {
  rows?: TreeData[];
  initial: string[];
  onOpen?: (node: { data: TreeData }) => Promise<boolean | void>;
  /** The node the page shows. */
  openNode?: { id: string; title: string } | null;
  onRefresh?: (row: TreeData) => void;
}) => {
  const [expanded, setExpanded] = useState(new Set(initial));
  const treeRef = useRef(null);
  useEffect(() => {
    lastSet = expanded;
  }, [expanded]);
  return (
    <OutlineView
      treeViewData={rows}
      setSnackbarMessage={jest.fn()}
      nodes={{}}
      currentVisibleNode={openNode}
      onOpenNodesTree={jest.fn()}
      treeRef={treeRef}
      specializationNumsUnder={{}}
      appName="app"
      expandedNodes={expanded}
      setExpandedNodes={setExpanded}
      onOutlineNodeOpen={onOpen}
      onOutlineNodeRefresh={onRefresh}
    />
  );
};

const chevronOf = (name: string, index = 0) => {
  const item = screen.getAllByText(name)[index].closest('[role="treeitem"]');
  return item!.querySelector(".arrowHitbox") as HTMLElement;
};

describe("the outline's open rows, shared with the graph", () => {
  it("starts with the rows open that the page keeps open", async () => {
    render(<Page initial={["r", "a"]} />);
    expect(await screen.findByText("Alpha one")).toBeInTheDocument();
  });

  it("puts a row the user opens or closes in the page's set", async () => {
    render(<Page initial={["r"]} />);
    await screen.findByText("Alpha");
    expect(screen.queryByText("Alpha one")).not.toBeInTheDocument();

    fireEvent.click(chevronOf("Alpha"));
    expect(await screen.findByText("Alpha one")).toBeInTheDocument();
    await waitFor(() => expect(lastSet.has("a")).toBe(true));

    fireEvent.click(chevronOf("Alpha"));
    await waitFor(() =>
      expect(screen.queryByText("Alpha one")).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(lastSet.has("a")).toBe(false));
    expect(lastSet.has("r")).toBe(true);
  });

  it("opens and closes every row of a node together", async () => {
    const twice = [
      row("r", "r", "Root", [
        row("r-a", "a", "Alpha", [row("r-a-x", "x", "Shared child")]),
        row("r-c", "c", "Gamma", [
          row("r-c-a", "a", "Alpha", [row("r-c-a-x", "x", "Shared child")]),
        ]),
      ]),
    ];
    render(<Page rows={twice} initial={["r", "c"]} />);
    await waitFor(() => expect(screen.getAllByText("Alpha")).toHaveLength(2));
    fireEvent.click(chevronOf("Alpha", 0));
    await waitFor(() =>
      expect(screen.getAllByText("Shared child")).toHaveLength(2),
    );
    fireEvent.click(chevronOf("Alpha", 1));
    await waitFor(() =>
      expect(screen.queryByText("Shared child")).not.toBeInTheDocument(),
    );
  });

  const lazyTree = [
    row("r", "r", "Root", [
      row("r-lazy", "lazy", "Lazy", [], {
        outlineSpineOnly: true,
        hasUnresolvedChildren: true,
      }),
    ]),
  ];

  it("reads the children of a lazy row the page keeps open", async () => {
    const onOpen = jest.fn().mockResolvedValue(true);
    render(<Page rows={lazyTree} initial={["r", "lazy"]} onOpen={onOpen} />);
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
    expect(onOpen.mock.calls[0][0].data.nodeId).toBe("lazy");
  });

  it("closes a row whose children cannot be read, and drops it from the set", async () => {
    const onOpen = jest.fn().mockResolvedValue(false);
    render(<Page rows={lazyTree} initial={["r", "lazy"]} onOpen={onOpen} />);
    await waitFor(() => expect(onOpen).toHaveBeenCalled());
    await waitFor(() => expect(lastSet.has("lazy")).toBe(false));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  // A page opened on a node a few rows down, as from a link: the outline
  // opens every row on the way to it at once, the rows under a row it has
  // just opened included, and keeps them open. (It opens the other
  // collections of the rows on the way too: expandAncestorCategories.)
  it("opens the whole path to the node the page opens on, and keeps it open", async () => {
    const deep = [
      row("act", "act", "Act", [
        row(
          "act-how",
          "act",
          "[Act how?]",
          [row("act-how-modify", "modify", "Modify")],
          { category: true },
        ),
        row(
          "act-what",
          "act",
          "[Act on what?]",
          [row("act-what-thing", "thing", "Thing")],
          { category: true },
        ),
      ]),
    ];
    render(
      <Page
        rows={deep}
        initial={[]}
        openNode={{ id: "modify", title: "Modify" }}
      />,
    );
    expect(await screen.findByText("Modify")).toBeInTheDocument();
    await waitFor(() =>
      expect([...lastSet].sort()).toEqual(["act", "act-how", "act-what"]),
    );
    // Still open once the page's set has caught up.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText("Modify")).toBeInTheDocument();
    expect(screen.getByText("Thing")).toBeInTheDocument();
  });

  it("asks the page to read a loaded row again when the user opens it", async () => {
    const onRefresh = jest.fn();
    const onOpen = jest.fn().mockResolvedValue(true);
    const rows = [
      row("r", "r", "Root", [
        row("r-a", "a", "Alpha", [row("r-a-a1", "a1", "Alpha one")]),
        row("r-c", "r", "[How]", [row("r-c-b", "b", "Beta")], {
          category: true,
        }),
        row("r-lazy", "lazy", "Lazy", [], {
          outlineSpineOnly: true,
          hasUnresolvedChildren: true,
        }),
      ]),
    ];
    render(
      <Page
        rows={rows}
        initial={["r"]}
        onOpen={onOpen}
        onRefresh={onRefresh}
      />,
    );
    await screen.findByText("Alpha");

    fireEvent.click(chevronOf("Alpha"));
    await screen.findByText("Alpha one");
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onRefresh.mock.calls[0][0].nodeId).toBe("a");

    // A collection is part of its node's level; a lazy row is read by
    // opening it.
    fireEvent.click(chevronOf("How"));
    await screen.findByText("Beta");
    fireEvent.click(chevronOf("Lazy"));
    await waitFor(() => expect(onOpen).toHaveBeenCalled());
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
