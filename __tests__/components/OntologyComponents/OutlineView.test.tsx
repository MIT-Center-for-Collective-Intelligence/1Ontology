/**
 * @jest-environment jsdom
 */
import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import OutlineView from "@components/components/OntologyComponents/OutlineView";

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
jest.mock("react-arborist", () => {
  const React = require("react");
  return { Tree: React.forwardRef(() => null) };
});

const tree = [
  {
    id: "act",
    nodeId: "act",
    name: "Act",
    nodeType: "activity",
    children: [
      { id: "act-create", nodeId: "create", name: "Create", nodeType: "activity" },
    ],
  },
];

const outline = (openId: string | null, pendingNodeId: string | null) => (
  <OutlineView
    treeViewData={tree}
    setSnackbarMessage={jest.fn()}
    nodes={{}}
    currentVisibleNode={openId ? { id: openId } : null}
    onOpenNodesTree={jest.fn()}
    treeRef={{ current: null }}
    specializationNumsUnder={{}}
    appName="app"
    pendingNodeId={pendingNodeId}
  />
);

const bar = () =>
  screen.queryByRole("progressbar", {
    name: "Finding the node in the outline",
    hidden: true,
  });

describe("OutlineView loading bar", () => {
  it("is absent when nothing is pending", () => {
    render(outline("create", null));
    expect(bar()).not.toBeInTheDocument();
  });

  it("shows while the page is still reading the node it opens next", () => {
    render(outline("act", "create"));
    expect(bar()).toBeInTheDocument();
  });

  it("shows until the open node's row is in the outline, then goes", async () => {
    const { rerender } = render(outline("elsewhere", "elsewhere"));
    expect(bar()).toBeInTheDocument();
    rerender(outline("elsewhere", null));
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });

  it("stays away when the open node's row is already in the outline", async () => {
    render(outline("create", "create"));
    await waitFor(() => expect(bar()).not.toBeInTheDocument());
  });
});
