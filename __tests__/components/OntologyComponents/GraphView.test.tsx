/**
 * @jest-environment jsdom
 */
import React, { useEffect, useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { TreeData } from "../../../src/types/INode";

const mockFlow = {
  zoomTo: jest.fn(),
  fitView: jest.fn(),
  setViewport: jest.fn(),
  getZoom: jest.fn(() => 1),
};
const mockFlowProps: { current: any } = { current: null };

jest.mock("@xyflow/react", () => {
  const React = require("react");
  return {
    ReactFlowProvider: ({ children }: any) => children,
    Handle: () => <span data-testid="handle" />,
    Position: { Left: "left", Right: "right" },
    ReactFlow: (props: any) => {
      mockFlowProps.current = props;
      const { onInit } = props;
      React.useEffect(() => {
        onInit?.(mockFlow);
      }, [onInit]);
      return (
        <div data-testid="flow">
          {props.nodes.map((node: any) => {
            const View = props.nodeTypes[node.type];
            return (
              <div
                key={node.id}
                onClick={(event) => props.onNodeClick?.(event, node)}
              >
                <View id={node.id} data={node.data} />
              </div>
            );
          })}
        </div>
      );
    },
    useReactFlow: () => mockFlow,
  };
});
jest.mock("@xyflow/react/dist/style.css", () => ({}));

import GraphView from "../../../src/components/OntologyComponents/GraphView";

const node = (id: string, name: string, children?: TreeData[]): TreeData =>
  ({ id, nodeId: id, name, nodeType: "activity", children }) as TreeData;

const tree = [
  node("root", "Root", [node("child", "Child", [node("grand", "Grand")])]),
];

// The graph keeps some state by view key while it is hidden; each test
// gets a key of its own unless it is testing that.
let viewKeySeq = 0;
const freshViewKey = () => `test-${++viewKeySeq}`;

const Harness = ({
  onOpen = jest.fn(),
  initialExpanded = new Set<string>(),
  viewKey = freshViewKey(),
  tree: rows = tree,
  visible = { id: "root" },
  onRefresh,
}: {
  onRefresh?: jest.Mock;
  onOpen?: jest.Mock;
  initialExpanded?: Set<string>;
  viewKey?: string;
  tree?: TreeData[];
  visible?: { id: string; specializations?: { nodes: { id: string }[] }[] };
}) => {
  const [expanded, setExpanded] = useState(new Set(initialExpanded));
  const [key] = useState(viewKey);
  return (
    <GraphView
      treeData={rows}
      expandedNodes={expanded}
      setExpandedNodes={setExpanded}
      onOpenNodeDagre={onOpen}
      onRefreshNodeChildren={onRefresh}
      currentVisibleNode={visible}
      maxLabelChars={28}
      maxFitScale={1}
      oNetTaskColor="#fb6c06"
      viewKey={key}
      measureText={(text) => Array.from(text).length * 7}
    />
  );
};

const lazyCreate = () =>
  ({
    ...node("create", "Create", []),
    outlineLoadChildren: true,
  }) as TreeData;

const LazyHarness = ({
  load,
  visible,
  alreadyExpanded = false,
}: {
  load: (row: any) => Promise<boolean>;
  visible: { id: string; specializations?: { nodes: { id: string }[] }[] };
  alreadyExpanded?: boolean;
}) => {
  const [rows, setRows] = useState<TreeData[]>([
    node("root", "Root", [lazyCreate()]),
  ]);
  const [expanded, setExpanded] = useState(
    new Set(alreadyExpanded ? ["create"] : []),
  );
  const [viewKey] = useState(freshViewKey);
  const onLoadNodeChildren = async (row: any) => {
    const loaded = await load(row);
    if (loaded) {
      setRows((previous) =>
        previous.map((root) => ({
          ...root,
          children: (root.children || []).map((child) =>
            child.nodeId === row.nodeId
              ? ({
                  ...child,
                  children: [
                    node("information", "Create information"),
                    node("objects", "Create physical objects"),
                  ],
                  outlineLoadChildren: false,
                } as TreeData)
              : child,
          ),
        })),
      );
    }
    return loaded;
  };
  return (
    <GraphView
      treeData={rows}
      expandedNodes={expanded}
      setExpandedNodes={setExpanded}
      onOpenNodeDagre={jest.fn()}
      onLoadNodeChildren={onLoadNodeChildren}
      currentVisibleNode={visible}
      maxLabelChars={28}
      maxFitScale={1}
      oNetTaskColor="#fb6c06"
      viewKey={viewKey}
      measureText={(text) => Array.from(text).length * 7}
    />
  );
};

beforeEach(() => {
  Object.values(mockFlow).forEach((fn) => fn.mockClear());
  mockFlow.getZoom.mockReturnValue(1);
});

describe("the React Flow graph", () => {
  it("opens the current node from the keyboard and toggles its children", async () => {
    const onOpen = jest.fn();
    render(<Harness onOpen={onOpen} initialExpanded={new Set(["root"])} />);
    const child = await screen.findByRole("button", { name: /^node: Child/ });
    fireEvent.keyDown(child, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith("child", "Child");
    expect(child).toHaveAttribute("aria-expanded", "true");
  });

  it("toggles a closed node from its count pill without opening it", async () => {
    const onOpen = jest.fn();
    render(<Harness onOpen={onOpen} initialExpanded={new Set(["root"])} />);
    const pill = await screen.findByRole("button", {
      name: /has a specialization under it/,
    });
    fireEvent.click(pill);
    expect(onOpen).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /^node: Grand/ }),
    ).toBeInTheDocument();
  });

  it("asks the page to read a loaded node again when it is opened", async () => {
    const onRefresh = jest.fn();
    render(
      <Harness onRefresh={onRefresh} initialExpanded={new Set(["root"])} />,
    );
    const pill = await screen.findByRole("button", {
      name: /has a specialization under it/,
    });
    fireEvent.click(pill);
    await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
    expect(onRefresh.mock.calls[0][0].nodeId).toBe("child");
  });

  it("fits the graph and zooms with its controls", async () => {
    render(<Harness initialExpanded={new Set(["root"])} />);
    await screen.findByRole("button", { name: /^node: Child/ });
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(mockFlow.zoomTo).toHaveBeenCalledWith(1.3, { duration: 200 });
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(mockFlow.zoomTo).toHaveBeenLastCalledWith(1 / 1.3, {
      duration: 200,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Show the whole graph" }),
    );
    expect(mockFlow.fitView).toHaveBeenCalledWith({
      padding: "28px",
      minZoom: 0.1,
      maxZoom: 1,
      duration: 350,
    });
  });

  it("counts the children of the open node before they are loaded", async () => {
    const rows = [
      node("root", "Root", [
        {
          ...node("create", "Create", []),
          outlineLoadChildren: true,
        } as TreeData,
      ]),
    ];
    render(
      <Harness
        tree={rows}
        visible={{
          id: "create",
          specializations: [
            {
              nodes: [{ id: "create-information" }, { id: "create-objects" }],
            },
          ],
        }}
      />,
    );
    const pill = await screen.findByRole("button", {
      name: /has 2 specializations under it/,
    });
    expect(pill).toHaveTextContent("2");
  });

  it("loads the children of a lazy node before opening it", async () => {
    const load = jest.fn().mockResolvedValue(true);
    render(
      <LazyHarness
        load={load}
        visible={{
          id: "create",
          specializations: [
            { nodes: [{ id: "information" }, { id: "objects" }] },
          ],
        }}
      />,
    );
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(load.mock.calls[0][0]).toMatchObject({
      id: "create",
      nodeId: "create",
      needsLoad: true,
      outlineLoadChildren: true,
    });
    expect(
      await screen.findByRole("button", { name: /^node: Create information/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^node: Create physical objects/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /has 2 specializations under it/ }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mockFlow.setViewport).toHaveBeenLastCalledWith(
        expect.objectContaining({ zoom: expect.any(Number) }),
        { duration: 350 },
      ),
    );
  });

  it("loads the children of a row that is already marked open", async () => {
    const load = jest.fn().mockResolvedValue(true);
    render(
      <LazyHarness
        alreadyExpanded
        load={load}
        visible={{
          id: "create",
          specializations: [
            { nodes: [{ id: "information" }, { id: "objects" }] },
          ],
        }}
      />,
    );
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole("button", { name: /^node: Create information/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^node: Create physical objects/ }),
    ).toBeInTheDocument();
  });

  it("keeps a node closed with its count when its children fail to load", async () => {
    const load = jest.fn().mockResolvedValue(false);
    render(
      <LazyHarness
        load={load}
        visible={{
          id: "create",
          specializations: [
            { nodes: [{ id: "information" }, { id: "objects" }] },
          ],
        }}
      />,
    );
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    const pill = await screen.findByRole("button", {
      name: /has 2 specializations under it/,
    });
    expect(pill).toHaveTextContent("2");
    const create = screen.getByRole("button", { name: /^node: Create/ });
    expect(create).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByRole("button", { name: /^node: Create information/ }),
    ).not.toBeInTheDocument();
  });

  it("remembers its viewport while the graph is hidden", async () => {
    const first = render(
      <Harness initialExpanded={new Set(["root"])} viewKey="viewport-test" />,
    );
    await screen.findByRole("button", { name: /^node: Child/ });
    await waitFor(() => expect(mockFlow.setViewport).toHaveBeenCalled());
    const saved = { x: 12, y: 34, zoom: 1.5 };
    mockFlowProps.current.onMoveEnd(null, saved);
    mockFlow.setViewport.mockClear();
    first.unmount();

    const again = render(
      <Harness initialExpanded={new Set(["root"])} viewKey="viewport-test" />,
    );
    await screen.findByRole("button", { name: /^node: Child/ });
    await waitFor(() =>
      expect(mockFlow.setViewport).toHaveBeenCalledWith(saved, {
        duration: 0,
      }),
    );
    again.unmount();
  });
  // Like the page: opening a node makes it the open node.
  const PageHarness = ({
    rows = tree,
    initialExpanded = new Set<string>(["root"]),
    initialVisible = "root",
  }: {
    rows?: TreeData[];
    initialExpanded?: Set<string>;
    initialVisible?: string;
  }) => {
    const [expanded, setExpanded] = useState(new Set(initialExpanded));
    const [visible, setVisible] = useState({ id: initialVisible });
    const [viewKey] = useState(freshViewKey);
    return (
      <GraphView
        treeData={rows}
        expandedNodes={expanded}
        setExpandedNodes={setExpanded}
        onOpenNodeDagre={(id: string) => setVisible({ id })}
        currentVisibleNode={visible}
        maxLabelChars={28}
        viewKey={viewKey}
        measureText={(text) => Array.from(text).length * 7}
      />
    );
  };
  const clickNode = (name: RegExp) =>
    fireEvent.click(screen.getByRole("button", { name }).parentElement!);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

  it("opens an expanded node without hiding its children; its pill hides them", async () => {
    render(<PageHarness initialExpanded={new Set(["root", "child"])} />);
    await screen.findByRole("button", { name: /^node: Grand/ });
    clickNode(/^node: Child/);
    await settle();
    expect(
      screen.getByRole("button", { name: /^node: Child, open, expanded/ }),
    ).toBeInTheDocument();
    clickNode(/^node: Child/);
    await settle();
    expect(
      screen.getByRole("button", { name: /^node: Child, open, expanded/ }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Hide the 1 specialization under Child.",
      }),
    );
    expect(
      screen.getByRole("button", { name: /^node: Child, open, collapsed/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^node: Grand/ }),
    ).not.toBeInTheDocument();
  });

  it("moves the camera once when a click opens a node and shows its children", async () => {
    render(<PageHarness />);
    await screen.findByRole("button", { name: /^node: Child/ });
    await settle();
    mockFlow.setViewport.mockClear();
    clickNode(/^node: Child/);
    await screen.findByRole("button", { name: /^node: Grand/ });
    await settle();
    expect(mockFlow.setViewport).toHaveBeenCalledTimes(1);
  });

  it("moves the camera once when a click opens a node already expanded", async () => {
    render(<PageHarness initialExpanded={new Set(["root", "child"])} />);
    await screen.findByRole("button", { name: /^node: Grand/ });
    await settle();
    mockFlow.setViewport.mockClear();
    clickNode(/^node: Grand/);
    await settle();
    expect(mockFlow.setViewport).toHaveBeenCalledTimes(1);
  });

  const many = (count: number) =>
    Array.from({ length: count }, (_, i) => node(`c${i}`, `Child ${i}`));

  it("shows the first children of a big node, and more from its \"more\" node", async () => {
    render(<PageHarness rows={[node("root", "Root", many(30))]} />);
    const more = await screen.findByRole("button", {
      name: "Show 10 more of 10 hidden specializations",
    });
    expect(screen.getAllByRole("button", { name: /^node: Child \d+$/ })).toHaveLength(20);
    fireEvent.keyDown(more, { key: "Enter" });
    expect(screen.getAllByRole("button", { name: /^node: Child \d+$/ })).toHaveLength(30);
    expect(
      screen.queryByRole("button", { name: /hidden specializations/ }),
    ).not.toBeInTheDocument();
  });

  it("shows the open node even past its parent's first children", async () => {
    render(
      <PageHarness
        rows={[node("root", "Root", many(30))]}
        initialVisible="c27"
      />,
    );
    expect(
      await screen.findByRole("button", { name: /^node: Child 27, open/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Show 9 more of 9 hidden specializations",
      }),
    ).toBeInTheDocument();
  });

  it("counts the children of a row that lists them but has not loaded them", async () => {
    const lazy = {
      ...node("lazy", "Lazy", []),
      outlineSpineOnly: true,
      childCount: 3,
    } as TreeData;
    render(<PageHarness rows={[node("root", "Root", [lazy])]} />);
    const pill = await screen.findByRole("button", {
      name: /has 3 specializations under it/,
    });
    expect(pill).toHaveTextContent("3");
  });

  it("opens the path to a node opened elsewhere", async () => {
    const deep = [
      node("root", "Root", [
        node("a", "A", [node("b", "B", [node("target", "Target")])]),
      ]),
    ];
    render(<Harness tree={deep} visible={{ id: "target" }} />);
    expect(
      await screen.findByRole("button", { name: /^node: Target, open/ }),
    ).toBeInTheDocument();
  });

  it("keeps a node the user closed closed when the graph is shown again", async () => {
    const Tabs = () => {
      const [expanded, setExpanded] = useState(new Set<string>(["root"]));
      const [shown, setShown] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setShown((s) => !s)}>
            switch
          </button>
          {shown && (
            <GraphView
              treeData={tree}
              expandedNodes={expanded}
              setExpandedNodes={setExpanded}
              onOpenNodeDagre={jest.fn()}
              currentVisibleNode={{ id: "child" }}
              viewKey="kept-closed-test"
              measureText={(text) => Array.from(text).length * 7}
            />
          )}
        </>
      );
    };
    render(<Tabs />);
    await screen.findByRole("button", { name: /^node: Grand/ });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Hide the 1 specialization under Child.",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "switch" }));
    fireEvent.click(screen.getByRole("button", { name: "switch" }));
    await screen.findByRole("button", { name: /^node: Child/ });
    await settle();
    expect(
      screen.queryByRole("button", { name: /^node: Grand/ }),
    ).not.toBeInTheDocument();
  });
});
