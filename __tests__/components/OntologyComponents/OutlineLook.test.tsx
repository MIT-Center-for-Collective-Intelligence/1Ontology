/**
 * @jest-environment jsdom
 */
import React, { useRef, useState } from "react";
import "@testing-library/jest-dom";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import OutlineView from "@components/components/OntologyComponents/OutlineView";
import { TreeData } from "@components/types/INode";

// How the outline's rows look, with the real react-arborist.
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

/*
 * Root
 *   [What?]          a collection
 *     Alpha
 *       Alpha one    <- open
 *         (O*Net) 21927 - Correlate data
 *     Beta
 */
const tree = [
  row("r", "r", "Root", [
    row(
      "r-what",
      "r",
      "[What?]",
      [
        row("r-a", "a", "Alpha", [
          row("r-a1", "a1", "Alpha one", [
            row("r-a1-t", "t", "(O*Net) 21927 - Correlate data", undefined, {
              oNetTask: true,
            }),
          ]),
        ]),
        row("r-b", "b", "Beta"),
      ],
      { category: true },
    ),
  ]),
];

const Page = ({ openNode }: { openNode: { id: string; title: string } }) => {
  // A collection is kept open by its row id, a node by its own.
  const [expanded, setExpanded] = useState(new Set(["r", "r-what", "a", "a1"]));
  const treeRef = useRef(null);
  return (
    <OutlineView
      treeViewData={tree}
      setSnackbarMessage={jest.fn()}
      nodes={{}}
      currentVisibleNode={openNode}
      onOpenNodesTree={jest.fn()}
      treeRef={treeRef}
      specializationNumsUnder={{}}
      appName="app"
      expandedNodes={expanded}
      setExpandedNodes={setExpanded}
    />
  );
};

const itemOf = (text: string) =>
  screen.getByText(text).closest('[role="treeitem"]') as HTMLElement;
const renderOpen = async () => {
  render(<Page openNode={{ id: "a1", title: "Alpha one" }} />);
  await screen.findByText("(O*Net) 21927 - Correlate data");
};

describe("how the outline's rows look", () => {
  it("shows an O*Net task's whole title, prefix and number included", async () => {
    await renderOpen();
    const item = itemOf("(O*Net) 21927 - Correlate data");
    expect(item.querySelector(".onetLabel")).not.toBeNull();
  });

  it("draws every guide line the same, whichever node is open", async () => {
    await renderOpen();
    const lines = document.querySelectorAll(".indentLines > div");
    expect(lines.length).toBeGreaterThan(0);
    lines.forEach((line) => expect(line.className).toBe(""));
  });

  it("puts a dot on a row with nothing under it, and only there", async () => {
    await renderOpen();
    expect(
      itemOf("(O*Net) 21927 - Correlate data").querySelector(".leafDot"),
    ).not.toBeNull();
    expect(itemOf("Beta").querySelector(".leafDot")).not.toBeNull();
    expect(itemOf("Alpha").querySelector(".leafDot")).toBeNull();
    expect(itemOf("What?").querySelector(".leafDot")).toBeNull();
  });

  it("marks the open row", async () => {
    await renderOpen();
    expect(itemOf("Alpha one").querySelector(".activeNode")).not.toBeNull();
    expect(itemOf("Alpha").querySelector(".activeNode")).toBeNull();
  });

  it("shows a cut-off title in full on hover, and a whole one not", async () => {
    await renderOpen();
    const cutOff = screen.getByText("(O*Net) 21927 - Correlate data");
    Object.defineProperty(cutOff, "scrollWidth", { value: 400 });
    Object.defineProperty(cutOff, "clientWidth", { value: 120 });
    fireEvent.mouseEnter(cutOff);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "(O*Net) 21927 - Correlate data",
    );
    fireEvent.mouseLeave(cutOff);
    await waitFor(() =>
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument(),
    );

    const whole = screen.getByText("Beta");
    Object.defineProperty(whole, "scrollWidth", { value: 40 });
    Object.defineProperty(whole, "clientWidth", { value: 120 });
    fireEvent.mouseEnter(whole);
    // Longer than the tooltip's delay.
    await act(() => new Promise((resolve) => setTimeout(resolve, 700)));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});
