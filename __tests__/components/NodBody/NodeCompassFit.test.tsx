/**
 * @jest-environment jsdom
 */
import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { INode } from "../../../src/types/INode";

jest.mock("@xyflow/react/dist/style.css", () => ({}));
jest.mock(
  "../../../src/components/OntologyComponents/SunburstNav",
  () => () => null,
);

// The real React Flow, with its instance's fitView watched.
const fitView = jest.fn();
jest.mock("@xyflow/react", () => {
  const actual = jest.requireActual("@xyflow/react");
  const React = require("react");
  return {
    ...actual,
    ReactFlow: (props: any) =>
      React.createElement(actual.ReactFlow, {
        ...props,
        onInit: (inst: any) => {
          const real = inst.fitView;
          inst.fitView = (options: any) => {
            fitView(options);
            return real(options);
          };
          props.onInit?.(inst);
        },
      }),
  };
});

import NodeCompass from "../../../src/components/NodBody/NodeCompass";

// A ResizeObserver the test reports through, for the canvas.
const observers: TestResizeObserver[] = [];
class TestResizeObserver {
  targets: Element[] = [];
  constructor(private callback: ResizeObserverCallback) {
    observers.push(this);
  }
  observe(target: Element) {
    this.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    this.targets = [];
  }
  report(target: Element) {
    if (this.targets.includes(target)) this.callback([], this as any);
  }
}

beforeAll(() => {
  (global as any).ResizeObserver = TestResizeObserver;
});
beforeEach(() => {
  fitView.mockClear();
});

const node = {
  id: "A",
  title: "Create (Physical Object)",
  generalizations: [
    { collectionName: "main", nodes: [{ id: "P", title: "Create" }] },
  ],
  specializations: [
    { collectionName: "main", nodes: [{ id: "C", title: "Create Art" }] },
  ],
  properties: {},
} as unknown as INode;

const renderCompass = () => {
  const view = render(
    <NodeCompass
      currentVisibleNode={node}
      relatedNodes={{}}
      navigateToNode={jest.fn()}
    />,
  );
  const canvas = view.container.querySelector(".react-flow")!
    .parentElement as HTMLElement;
  const resize = (width: number, height: number) => {
    Object.defineProperty(canvas, "clientWidth", {
      value: width,
      configurable: true,
    });
    Object.defineProperty(canvas, "clientHeight", {
      value: height,
      configurable: true,
    });
    for (const observer of observers) observer.report(canvas);
  };
  return { ...view, resize };
};

describe("NodeCompass fitting", () => {
  it("fits again when its canvas changes size", async () => {
    const { resize } = renderCompass();
    await waitFor(() => expect(fitView).toHaveBeenCalled());
    fitView.mockClear();

    resize(800, 540);
    await waitFor(() => expect(fitView).toHaveBeenCalledTimes(1));
    // Not again for the same size.
    resize(800, 540);
    await new Promise((r) => setTimeout(r, 50));
    expect(fitView).toHaveBeenCalledTimes(1);
  });

  it("keeps the user's zoom when the canvas changes size", async () => {
    const { container, resize } = renderCompass();
    await waitFor(() => expect(fitView).toHaveBeenCalled());
    fireEvent.click(container.querySelector(".react-flow__controls-zoomin")!);
    fitView.mockClear();

    resize(700, 540);
    await new Promise((r) => setTimeout(r, 50));
    expect(fitView).not.toHaveBeenCalled();
  });

  it("fits clear of what covers it from its fit button", async () => {
    const { container } = renderCompass();
    await waitFor(() => expect(fitView).toHaveBeenCalled());
    fitView.mockClear();
    fireEvent.click(container.querySelector(".react-flow__controls-fitview")!);
    // React Flow's own fit, then the compass's, with its padding by side.
    await waitFor(() =>
      expect(fitView).toHaveBeenLastCalledWith(
        expect.objectContaining({
          padding: expect.objectContaining({ top: expect.any(String) }),
        }),
      ),
    );
  });
});
