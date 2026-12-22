/**
 * @jest-environment jsdom
 */
import React, { useState } from "react";
import { render, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { TreeData } from "../../../src/types/INode";

jest.mock("@xyflow/react/dist/style.css", () => ({}));

import GraphView from "../../../src/components/OntologyComponents/GraphView";

// The real React Flow, in jsdom, which does no layout; and this observer never
// reports a size. React Flow then never measures a node, as for a node it does
// not render (off screen) or one whose measurement was lost: the graph has to
// draw its edges without measurements.
class SilentResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  (global as any).ResizeObserver = SilentResizeObserver;
});

const row = (id: string, name: string, children?: TreeData[]): TreeData =>
  ({ id, nodeId: id, name, nodeType: "activity", children }) as TreeData;

let viewKeySeq = 0;

const Graph = ({ tree, open }: { tree: TreeData[]; open: string }) => {
  const [expanded, setExpanded] = useState(new Set([open]));
  const [viewKey] = useState(() => `edges-${++viewKeySeq}`);
  return (
    <div style={{ width: 500, height: 500 }}>
      <GraphView
        treeData={tree}
        expandedNodes={expanded}
        setExpandedNodes={setExpanded}
        onOpenNodeDagre={jest.fn()}
        currentVisibleNode={{ id: open }}
        viewKey={viewKey}
        measureText={(text) => text.length * 7}
      />
    </div>
  );
};

const renderedEdges = (container: HTMLElement) =>
  container.querySelectorAll(".react-flow__edge");
const renderedNodeIds = (container: HTMLElement) =>
  new Set(
    Array.from(container.querySelectorAll(".react-flow__node")).map((n) =>
      n.getAttribute("data-id"),
    ),
  );

describe("the graph's edges, without measuring a node", () => {
  it("draws an edge to each child of the open node", async () => {
    const tree = [
      row("root", "Root", [
        row("a", "Alpha"),
        row("b", "Beta"),
        row("c", "Gamma"),
      ]),
    ];
    const { container } = render(<Graph tree={tree} open="root" />);
    await waitFor(() => expect(renderedEdges(container)).toHaveLength(3));
  });

  it("draws an edge to a node it does not render, off screen", async () => {
    // Each level to the right of the last: past the first, off the 500px
    // view, where onlyRenderVisibleElements renders no node.
    const chain = row("n0", "Level zero", [
      row("n1", "Level one", [
        row("n2", "Level two", [row("n3", "Level three")]),
      ]),
    ]);
    const Chain = () => {
      const [expanded, setExpanded] = useState(new Set(["n0", "n1", "n2"]));
      const [viewKey] = useState(() => `edges-${++viewKeySeq}`);
      return (
        <GraphView
          treeData={[chain]}
          expandedNodes={expanded}
          setExpandedNodes={setExpanded}
          onOpenNodeDagre={jest.fn()}
          currentVisibleNode={{ id: "n0" }}
          viewKey={viewKey}
          measureText={(text) => text.length * 7}
        />
      );
    };
    const { container } = render(<Chain />);
    // Once the graph has centred the open node, the node it leads to is off
    // the view and not rendered.
    await waitFor(() => {
      expect(renderedNodeIds(container).has("n0")).toBe(true);
      expect(renderedNodeIds(container).has("n1")).toBe(false);
    });
    const edgeIds = Array.from(renderedEdges(container)).map((e) =>
      e.getAttribute("data-id"),
    );
    expect(edgeIds).toContain("n0->n1");
  });
});
