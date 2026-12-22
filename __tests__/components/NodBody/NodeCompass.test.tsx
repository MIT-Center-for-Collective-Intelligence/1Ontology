/**
 * @jest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { INode } from "../../../src/types/INode";

jest.mock("@xyflow/react/dist/style.css", () => ({}));
jest.mock(
  "../../../src/components/OntologyComponents/SunburstNav",
  () => () => null,
);

import NodeCompass, {
  coveredTopOf,
} from "../../../src/components/NodBody/NodeCompass";

// jsdom does no layout, and this observer never reports a size: the compass
// has to be drawn without the browser measuring any of its boxes, which is
// what failed on the live site when a measurement was lost.
class SilentResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => {
  (global as any).ResizeObserver = SilentResizeObserver;
});

const link = (id: string, title: string) => ({ id, title });

const makeNode = (
  id: string,
  title: string,
  parents: Array<[string, string]>,
  children: Array<[string, string]>,
): INode =>
  ({
    id,
    title,
    generalizations: [
      { collectionName: "main", nodes: parents.map(([i, t]) => link(i, t)) },
    ],
    specializations: [
      { collectionName: "main", nodes: children.map(([i, t]) => link(i, t)) },
    ],
    properties: {},
  }) as unknown as INode;

const physicalObject = makeNode(
  "A",
  "Create (Physical Object)",
  [["P", "Create physical objects"]],
  [
    ["C0", "Create Artwork"],
    ["C1", "Create Corebox"],
    ["C2", "Create Cuisine"],
  ],
);
const artwork = makeNode(
  "C0",
  "Create Artwork",
  [["A", "Create (Physical Object)"]],
  [["T", "(O*Net) 11000 - Create sculptures"]],
);

const flowNodes = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(".react-flow__node"));

const renderCompass = (node: INode) => {
  const props = {
    currentVisibleNode: node,
    relatedNodes: {},
    navigateToNode: jest.fn(),
  };
  const view = render(<NodeCompass {...props} />);
  return {
    ...view,
    show: (next: INode) =>
      view.rerender(<NodeCompass {...props} currentVisibleNode={next} />),
  };
};

describe("NodeCompass", () => {
  it("draws the open node, the side headings and every arrow without measuring", () => {
    const { container } = renderCompass(physicalObject);

    const nodes = flowNodes(container);
    const ids = nodes.map((n) => n.getAttribute("data-id"));
    expect(ids).toEqual(
      expect.arrayContaining(["__center__", "lbl-left", "lbl-right"]),
    );
    for (const n of nodes) expect(n.style.visibility).toBe("visible");
    expect(screen.getByText("Create (Physical Object)")).toBeInTheDocument();
    expect(screen.getByText(/Generalizations \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Specializations \(3\)/)).toBeInTheDocument();
    // One arrow from the open node to each parent and child.
    expect(container.querySelectorAll(".react-flow__edge")).toHaveLength(4);
  });

  it("keeps everything drawn when new node objects replace the old ones", () => {
    const { container, show } = renderCompass(physicalObject);

    // A fresh copy of the same node (a live update), then another node.
    show({ ...physicalObject } as INode);
    show(artwork);

    const nodes = flowNodes(container);
    for (const n of nodes) expect(n.style.visibility).toBe("visible");
    expect(screen.getByText("Create Artwork")).toBeInTheDocument();
    expect(container.querySelectorAll(".react-flow__edge")).toHaveLength(2);
  });
});

describe("NodeCompass's Back button", () => {
  const backButton = () => screen.getByRole("button", { name: /back/i });

  it("goes back through the nodes the compass has shown", () => {
    const navigateToNode = jest.fn();
    const props = { relatedNodes: {}, navigateToNode };
    const view = render(
      <NodeCompass {...props} currentVisibleNode={physicalObject} />,
    );
    expect(backButton()).toBeDisabled();
    view.rerender(<NodeCompass {...props} currentVisibleNode={artwork} />);
    fireEvent.click(backButton());
    expect(navigateToNode).toHaveBeenCalledWith("A");
  });

  // The node page keeps the history, and the compass shows it even when it
  // has just been rebuilt (the page shows a placeholder while it reads a
  // node, which takes the compass away).
  it("uses the history the page keeps, from its first render", () => {
    const onBack = jest.fn();
    const navigateToNode = jest.fn();
    render(
      <NodeCompass
        currentVisibleNode={artwork}
        relatedNodes={{}}
        navigateToNode={navigateToNode}
        backTo="A"
        onBack={onBack}
      />,
    );
    expect(backButton()).toBeEnabled();
    fireEvent.click(backButton());
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(navigateToNode).not.toHaveBeenCalled();
  });

  it("is off when the page's history is empty", () => {
    render(
      <NodeCompass
        currentVisibleNode={artwork}
        relatedNodes={{}}
        navigateToNode={jest.fn()}
        backTo={null}
        onBack={jest.fn()}
      />,
    );
    expect(backButton()).toBeDisabled();
  });
});

describe("coveredTopOf", () => {
  const el = (r: Partial<DOMRect>) =>
    ({
      getBoundingClientRect: () =>
        ({ top: 0, bottom: 0, left: 0, right: 0, height: 0, ...r }) as DOMRect,
    }) as HTMLElement;
  const canvas = el({ top: 100, bottom: 640, left: 0, right: 1000, height: 540 });

  it("is how far a bar above the canvas reaches into it", () => {
    expect(coveredTopOf(el({ top: 0, bottom: 180, left: 0, right: 1000 }), canvas)).toBe(80);
  });

  it("is zero when nothing covers the canvas", () => {
    expect(coveredTopOf(null, canvas)).toBe(0);
    // The bar ends above the canvas.
    expect(coveredTopOf(el({ top: 0, bottom: 90, left: 0, right: 1000 }), canvas)).toBe(0);
    // Beside the canvas, or below its top.
    expect(coveredTopOf(el({ top: 0, bottom: 300, left: 1000, right: 1200 }), canvas)).toBe(0);
    expect(coveredTopOf(el({ top: 200, bottom: 300, left: 0, right: 1000 }), canvas)).toBe(0);
  });

  it("never gives up more than half the canvas", () => {
    expect(coveredTopOf(el({ top: 0, bottom: 600, left: 0, right: 1000 }), canvas)).toBe(270);
  });
});
