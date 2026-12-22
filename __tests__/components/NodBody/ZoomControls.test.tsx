/**
 * @jest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

let mockZoom = 0.81;
const mockZoomTo = jest.fn();
jest.mock("@xyflow/react", () => ({
  Panel: ({ children }: any) => <div>{children}</div>,
  MiniMap: () => null,
  useViewport: () => ({ x: 0, y: 0, zoom: mockZoom }),
  useReactFlow: () => ({ zoomTo: mockZoomTo }),
  useStore: (select: (s: any) => unknown) =>
    select({ minZoom: 0.35, maxZoom: 2 }),
}));
// ESM-only modules this Jest setup cannot load; the controls do not use them.
jest.mock("react-markdown", () => ({ __esModule: true, default: () => null }));
jest.mock("remark-math", () => ({ __esModule: true, default: () => null }));
jest.mock("rehype-katex", () => ({ __esModule: true, default: () => null }));
jest.mock("katex/dist/katex.min.css", () => ({}));
jest.mock(
  "../../../src/components/NodBody/AlgorithmFlowVisualizer/NodeComponent",
  () => ({
    KIND_LABEL: {},
    KindIcon: () => null,
    KindTile: () => null,
    useSurface: () => ({}),
  }),
);
jest.mock(
  "../../../src/components/NodBody/AlgorithmFlowVisualizer/FlowGenerator",
  () => ({
    conditionText: () => "",
    kindColor: () => "#888",
  }),
);

import { ControlPanel } from "../../../src/components/NodBody/AlgorithmFlowVisualizer/FlowUIComponents";

const handlers = () => ({
  onZoomIn: jest.fn(),
  onZoomOut: jest.fn(),
  onFitView: jest.fn(),
});

beforeEach(() => {
  mockZoom = 0.81;
  mockZoomTo.mockClear();
});

describe("the zoom toolbar", () => {
  it("zooms, shows the level, goes back to 100% from it, and fits", () => {
    const on = handlers();
    render(<ControlPanel {...on} />);
    expect(screen.getByRole("toolbar", { name: "Zoom" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(on.onZoomIn).toHaveBeenCalledTimes(1);
    expect(on.onZoomOut).toHaveBeenCalledTimes(1);

    const level = screen.getByRole("button", { name: /Zoom 81%/ });
    expect(level).toHaveTextContent("81%");
    fireEvent.click(level);
    expect(mockZoomTo).toHaveBeenCalledWith(1, { duration: 200 });

    fireEvent.click(screen.getByRole("button", { name: "Fit the whole chart" }));
    expect(on.onFitView).toHaveBeenCalledTimes(1);
  });

  it("greys out zooming further at the smallest and the largest zoom", () => {
    mockZoom = 0.35;
    const { rerender } = render(<ControlPanel {...handlers()} />);
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeEnabled();

    mockZoom = 2;
    rerender(<ControlPanel {...handlers()} />);
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Zoom out" })).toBeEnabled();
  });
});
