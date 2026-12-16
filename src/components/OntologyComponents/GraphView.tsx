import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import * as d3 from "d3";
import dagreD3 from "dagre-d3";
import { Box, IconButton, Tooltip, useTheme } from "@mui/material";
import AddRoundedIcon from "@mui/icons-material/AddRounded";
import RemoveRoundedIcon from "@mui/icons-material/RemoveRounded";
import FitScreenRoundedIcon from "@mui/icons-material/FitScreenRounded";
import MyLocationRoundedIcon from "@mui/icons-material/MyLocationRounded";
import { TreeData } from "@components/types/INode";
import {
  ONET_ACTIVE_FILL,
  ONET_COLOR,
  ONET_TEXT_COLOR,
} from "@components/lib/CONSTANTS";

type GraphZoomState = {
  translateX: number;
  translateY: number;
  scale: number;
};

type GraphViewProps = {
  treeData: TreeData[];
  setExpandedNodes: (state: Set<string>) => void;
  expandedNodes: Set<string>;
  onOpenNodeDagre: (ontologyId: string, nodeTitle?: string) => void;
  currentVisibleNode: { id?: string } | null;
  /** When set, labels wrap onto new lines after about this many characters. */
  maxLabelChars?: number;
  /** Height of the graph; fills the parent by default. */
  height?: number | string;
  /** When set, the initial fit-to-screen zoom never goes above this scale. */
  maxFitScale?: number;
  /** When set, nodes marked `oNetTask` get this border and text color. */
  oNetTaskColor?: string;
};

// Breaks a label into lines of at most `maxChars` characters, at spaces where
// possible (overlong words are cut). dagre-d3 draws each "\n" as a new line.
const wrapLabel = (text: string, maxChars: number): string => {
  const lines: string[] = [];
  let line: string[] = [];
  for (const word of (text || "").split(/\s+/).filter(Boolean)) {
    let chars = Array.from(word);
    while (chars.length > maxChars) {
      if (line.length > 0) {
        lines.push(line.join(""));
        line = [];
      }
      lines.push(chars.slice(0, maxChars).join(""));
      chars = chars.slice(maxChars);
    }
    const next = line.length > 0 ? [...line, " ", ...chars] : chars;
    if (next.length <= maxChars) {
      line = next;
    } else {
      lines.push(line.join(""));
      line = chars;
    }
  }
  if (line.length > 0) {
    lines.push(line.join(""));
  }
  return lines.join("\n");
};

const NODE_RADIUS = 16;
const LABEL_FONT_PX = 14;
/** The zoom the graph opens at, and how far the buttons and wheel can go. */
const OPEN_SCALE = 0.9;
const SCALE_EXTENT: [number, number] = [0.1, 2.5];
const ZOOM_STEP = 1.3;
/** Where a centred node goes across the panel: right of the middle, so the
 * node it comes from is in view too. */
const CENTER_X = 0.58;
const FIT_MARGIN = 24;

type NodeColors = { fill: string; stroke: string; text: string };
type GraphPalette = {
  surface: string;
  node: NodeColors;
  category: NodeColors;
  active: NodeColors;
  onet: NodeColors;
  onetActive: NodeColors;
  edge: string;
  pathEdge: string;
  countFill: string;
  countText: string;
  controlFill: string;
  controlBorder: string;
};

/** The graph's colors follow the outline's: orange collections and O*NET
 * tasks, and the open node green with a light border. */
const PALETTES: { dark: GraphPalette; light: GraphPalette } = {
  dark: {
    surface: "#2f3136",
    node: {
      fill: "#3d4048",
      stroke: "rgba(255, 255, 255, 0.14)",
      text: "#eef0f4",
    },
    category: {
      fill: "#3b342a",
      stroke: "rgba(245, 167, 66, 0.5)",
      text: "#f5a742",
    },
    active: {
      fill: "#2f5b3a",
      stroke: "rgba(255, 255, 255, 0.8)",
      text: "#ffffff",
    },
    onet: { fill: "#3d4048", stroke: ONET_COLOR, text: "#ff9a57" },
    onetActive: { fill: "#54331c", stroke: ONET_COLOR, text: "#ffd2b0" },
    edge: "rgba(160, 174, 192, 0.45)",
    pathEdge: "#f5a742",
    countFill: "#565b66",
    countText: "#ffffff",
    controlFill: "#3d4048",
    controlBorder: "rgba(255, 255, 255, 0.14)",
  },
  light: {
    surface: "#eef2f7",
    node: { fill: "#ffffff", stroke: "#c5cfdb", text: "#1f2937" },
    category: { fill: "#fff4e0", stroke: "#eab061", text: "#9a5206" },
    active: { fill: "#d3eed7", stroke: "#4caf50", text: "#14361b" },
    onet: { fill: "#ffffff", stroke: ONET_COLOR, text: ONET_TEXT_COLOR },
    onetActive: {
      fill: ONET_ACTIVE_FILL,
      stroke: ONET_COLOR,
      text: ONET_TEXT_COLOR,
    },
    edge: "#aab6c5",
    pathEdge: "#e9821c",
    countFill: "#64748b",
    countText: "#ffffff",
    controlFill: "#ffffff",
    controlBorder: "#c5cfdb",
  },
};

const GraphView = ({
  treeData,
  expandedNodes,
  setExpandedNodes,
  onOpenNodeDagre,
  currentVisibleNode,
  maxLabelChars,
  height = "100%",
  maxFitScale,
  oNetTaskColor,
}: GraphViewProps) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const theme = useTheme();
  const palette = PALETTES[theme.palette.mode === "dark" ? "dark" : "light"];
  const [graph, setGraph] = useState<any>(null);
  // Kept across redraws. A ref, so moving the graph does not re-render it.
  const zoomStateRef = useRef<GraphZoomState>({
    translateX: 0,
    translateY: 0,
    scale: 0,
  });
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const hasInitializedRef = useRef(false);
  const lastVisibleNodeIdRef = useRef<string | null>(null);
  const lastTreeDataLengthRef = useRef<number>(0);
  const lastRootNodeIdsRef = useRef<string>("");

  const getNodeId = useCallback(
    (node: TreeData): string =>
      node.category ? node.id : node.nodeId || node.id || "",
    [],
  );

  const updateZoomState = useCallback((nextZoomState: GraphZoomState) => {
    zoomStateRef.current = nextZoomState;
  }, []);

  /** O*NET tasks get an orange border and text, not a colored fill. */
  const isONetNode = useCallback(
    (node: TreeData) =>
      !!oNetTaskColor && !node.category && !!node.oNetTask,
    [oNetTaskColor],
  );

  const getNodeColors = useCallback(
    (node: TreeData, nodeId: string): NodeColors => {
      const active = !node.category && currentVisibleNode?.id === nodeId;
      // Green behind O*NET's orange text is hard to read; an open O*NET task
      // gets an orange tint instead.
      if (isONetNode(node)) return active ? palette.onetActive : palette.onet;
      if (active) return palette.active;
      return node.category ? palette.category : palette.node;
    },
    [currentVisibleNode?.id, isONetNode, palette],
  );

  const getLabelStyle = useCallback(
    (node: TreeData, nodeId: string): string => {
      const { text } = getNodeColors(node, nodeId);
      const strong = node.category || currentVisibleNode?.id === nodeId;
      return `fill: ${text}; font-size: ${LABEL_FONT_PX}px; font-weight: ${strong ? 600 : 400}; cursor: pointer;`;
    },
    [currentVisibleNode?.id, getNodeColors],
  );

  const getNodeStyle = useCallback(
    (node: TreeData, nodeId: string): string => {
      const { fill, stroke } = getNodeColors(node, nodeId);
      const active = !node.category && currentVisibleNode?.id === nodeId;
      return `fill: ${fill}; stroke: ${stroke}; stroke-width: ${active ? 1.75 : 1}px; cursor: pointer;`;
    },
    [currentVisibleNode?.id, getNodeColors],
  );

  const toggleExpandedNode = useCallback(
    (nodeId: string) => {
      const newExpandedNodes = new Set(expandedNodes);
      if (newExpandedNodes.has(nodeId)) {
        newExpandedNodes.delete(nodeId);
      } else {
        newExpandedNodes.add(nodeId);
      }
      setExpandedNodes(newExpandedNodes);
    },
    [expandedNodes, setExpandedNodes],
  );

  const centerNodeTransform = useCallback(
    (
      svgWidth: number,
      svgHeight: number,
      nodePosition: { x: number; y: number },
      scale: number,
    ) => {
      const translateX = svgWidth * CENTER_X - nodePosition.x * scale;
      const translateY = svgHeight / 2.5 - nodePosition.y * scale;
      return { translateX, translateY };
    },
    [],
  );

  useEffect(() => {
    const currentRootNodeIds = treeData
      .map(getNodeId)
      .filter(Boolean)
      .join(",");

    if (
      currentRootNodeIds !== lastRootNodeIdsRef.current &&
      lastRootNodeIdsRef.current !== ""
    ) {
      hasInitializedRef.current = false;
    }
    lastRootNodeIdsRef.current = currentRootNodeIds;

    if (treeData.length === 0 && lastTreeDataLengthRef.current > 0) {
      hasInitializedRef.current = false;
    }
    lastTreeDataLengthRef.current = treeData.length;
  }, [getNodeId, treeData]);

  // Helper to check if a nodeId belongs to a category node
  const isCategoryNodeId = useCallback(
    function checkCategoryNodeId(nodeId: string, nodes: TreeData[]): boolean {
      for (const node of nodes) {
        const currentNodeId = getNodeId(node);
        if (currentNodeId === nodeId) {
          return node.category === true;
        }
        if (node.children && node.children.length > 0) {
          if (checkCategoryNodeId(nodeId, node.children)) {
            return true;
          }
        }
      }
      return false;
    },
    [getNodeId],
  );

  // Helper to find node by ID in tree
  const findNodeById = useCallback(
    function searchNodeById(
      nodes: TreeData[],
      targetId: string,
    ): TreeData | null {
      for (const node of nodes) {
        const currentNodeId = getNodeId(node);
        if (currentNodeId === targetId) {
          return node;
        }
        if (node.children && node.children.length > 0) {
          const found = searchNodeById(node.children, targetId);
          if (found) return found;
        }
      }
      return null;
    },
    [getNodeId],
  );

  useEffect(() => {
    const visibleNodeId = currentVisibleNode?.id || null;
    if (visibleNodeId === lastVisibleNodeIdRef.current) {
      return;
    }

    lastVisibleNodeIdRef.current = visibleNodeId;
    if (!visibleNodeId || isCategoryNodeId(visibleNodeId, treeData)) {
      return;
    }

    if (!expandedNodes.has(visibleNodeId)) {
      const newExpandedNodes = new Set(expandedNodes);
      newExpandedNodes.add(visibleNodeId);
      setExpandedNodes(newExpandedNodes);
    }
  }, [
    currentVisibleNode?.id,
    expandedNodes,
    isCategoryNodeId,
    setExpandedNodes,
    treeData,
  ]);

  const handleNodeClick = useCallback(
    (nodeId: string) => {
      // Find the node to get its name
      const clickedNode = findNodeById(treeData, nodeId);
      const nodeName = clickedNode?.name || "";

      // Category nodes should only expand/collapse
      if (!isCategoryNodeId(nodeId, treeData)) {
        onOpenNodeDagre(nodeId, nodeName);
      }

      toggleExpandedNode(nodeId);
    },
    [
      findNodeById,
      isCategoryNodeId,
      onOpenNodeDagre,
      treeData,
      toggleExpandedNode,
    ],
  );

  // This function is responsible for drawing nodes on a graph based on the provided node data.
  // It takes an node object and a graph object as parameters.
  const onDrawNode = useCallback(
    function drawNode(node: TreeData, graphRef: any, openPath: Set<string>) {
      // For category nodes, use the id with collection name
      // For regular nodes, use nodeId which is documentId
      const nodeId = getNodeId(node);

      // Check if the graph already has a node with the current nodeId.
      if (!graphRef.hasNode(nodeId)) {
        // If the node doesn't exist, add it to the graph with specified properties.
        graphRef.setNode(nodeId, {
          label: maxLabelChars
            ? wrapLabel(node.name, maxLabelChars)
            : node.name,
          style: getNodeStyle(node, nodeId),
          labelStyle: getLabelStyle(node, nodeId), // Set style for the node label.
          paddingX: 14,
          paddingY: 8,
          shape: "rect", // Set the shape to rectangle
          rx: NODE_RADIUS, // Horizontal radius for rounded corners
          ry: NODE_RADIUS, // Vertical radius for rounded corners
          dataAttr: { "data-node-id": nodeId },
        });
      }

      // Check if the current node  is expanded (based on the global set of expandedNodes).
      if (expandedNodes.has(nodeId)) {
        // If expanded, iterate through children and draw edges connecting them to the current node.
        const children = node.children || [];
        for (let childNode of children) {
          // Recursively call the onDrawNode function for each child-node.
          drawNode(childNode, graphRef, openPath);

          const childNodeId = getNodeId(childNode);
          // The way from the root to the open node stands out from the rest.
          const onPath = openPath.has(nodeId) && openPath.has(childNodeId);
          // Add an edge between the current node and the child-node  with specified properties.
          graphRef.setEdge(nodeId, childNodeId, {
            style: `stroke: ${onPath ? palette.pathEdge : palette.edge}; stroke-width: ${onPath ? 2 : 1.25}px; fill: none;`,
            // The graph reads left to right, so the edges need no arrowheads.
            arrowhead: "undirected",
          });
        }
      }
    },
    [
      expandedNodes,
      getNodeId,
      getNodeStyle,
      getLabelStyle,
      maxLabelChars,
      palette,
    ],
  );

  // Helper function to find all ancestor node IDs for a target node
  const findAncestorIds = useCallback(
    (nodesTree: TreeData[], targetNodeId: string): string[] => {
      const ancestors: string[] = [];

      const searchTree = (nodes: TreeData[], path: string[]): boolean => {
        for (const node of nodes) {
          const currentNodeId = getNodeId(node);
          const newPath = [...path, currentNodeId];
          if (
            !node.category &&
            (node.nodeId === targetNodeId || node.id === targetNodeId)
          ) {
            ancestors.push(...path);
            return true;
          }

          if (node.children && node.children.length > 0) {
            if (searchTree(node.children, newPath)) {
              return true;
            }
          }
        }
        return false;
      };

      searchTree(nodesTree, []);
      return ancestors;
    },
    [getNodeId],
  );

  const indicateHiddenNodes = useCallback(
    function addHiddenNodeIndicators(node: TreeData, svgGroup: any) {
      const nodeId = getNodeId(node);
      const children = node.children || [];
      const childCount = children.length;
      const isExpanded = expandedNodes.has(nodeId);
      if (childCount === 0) {
        return;
      }

      const nodeSelection = svgGroup.select(`g[data-node-id="${nodeId}"]`);

      if (!nodeSelection.empty()) {
        // Clean any previous indicator on redraw
        nodeSelection.selectAll("g.child-indicator").remove();

        if (!isExpanded) {
          const bbox = (nodeSelection.node() as SVGGraphicsElement).getBBox();
          const nodeXPosition = bbox.width / 2;
          const indicatorText = `${childCount}`;
          const indicatorWidth = 12 + indicatorText.length * 7;
          const indicatorTooltipText = `This ${node.category ? "collection" : "node"} has ${childCount === 1 ? "a" : childCount} specialization${childCount > 1 ? "s" : ""} under it. Click to expand.`;

          const indicatorGroup = nodeSelection
            .append("g")
            .attr("class", "child-indicator")
            .attr("transform", `translate(${nodeXPosition + 5 + indicatorWidth / 2}, 0)`)
            .style("pointer-events", "auto")
            .style("cursor", "pointer");

          let tooltip = d3
            .select("body")
            .select<HTMLDivElement>("div.graph-tooltip");
          if (tooltip.empty()) {
            tooltip = d3
              .select("body")
              .append("div")
              .attr("class", "graph-tooltip")
              .style("position", "absolute")
              .style("background", "rgba(0, 0, 0, 0.85)")
              .style("color", "#fff")
              .style("padding", "6px 10px")
              .style("border-radius", "4px")
              .style("font-size", "12px")
              .style("pointer-events", "none")
              .style("opacity", 0)
              .style("z-index", "1000")
              .style("box-shadow", "0 2px 4px rgba(0,0,0,0.2)");
          }

          indicatorGroup
            .on("click", (event: any) => {
              event.stopPropagation();
              tooltip.style("opacity", 0);
              toggleExpandedNode(nodeId);
            })
            .on("mouseover", (event: any) => {
              tooltip.transition().duration(100).style("opacity", 1);
              tooltip
                .html(indicatorTooltipText)
                .style("left", event.pageX + 10 + "px")
                .style("top", event.pageY - 28 + "px");
            })
            .on("mousemove", (event: any) => {
              tooltip
                .style("left", event.pageX + 10 + "px")
                .style("top", event.pageY - 28 + "px");
            })
            .on("mouseout", () => {
              tooltip.transition().duration(200).style("opacity", 0);
            });

          indicatorGroup
            .append("rect")
            .attr("x", -indicatorWidth / 2)
            .attr("y", -9)
            .attr("width", indicatorWidth)
            .attr("height", 18)
            .attr("rx", 9)
            .attr("fill", palette.countFill);

          indicatorGroup
            .append("text")
            .attr("text-anchor", "middle")
            .attr("dy", "0.35em")
            .attr("fill", palette.countText)
            .attr("font-size", "11px")
            .attr("font-weight", "600")
            .text(indicatorText);
        }
      }

      if (!isExpanded) {
        return;
      }

      // Recursively check children
      for (let childNode of children) {
        addHiddenNodeIndicators(childNode, svgGroup);
      }
    },
    [expandedNodes, getNodeId, palette, toggleExpandedNode],
  );

  /** The zoom that shows the whole drawn graph, centred. */
  const fitTransform = useCallback(
    (svgWidth: number, svgHeight: number, width: number, height: number) => {
      const scale = Math.max(
        SCALE_EXTENT[0],
        Math.min(
          (svgWidth - 2 * FIT_MARGIN) / width,
          (svgHeight - 2 * FIT_MARGIN) / height,
          maxFitScale ?? SCALE_EXTENT[1],
        ),
      );
      return d3.zoomIdentity
        .translate(
          (svgWidth - width * scale) / 2,
          (svgHeight - height * scale) / 2,
        )
        .scale(scale);
    },
    [maxFitScale],
  );

  useEffect(() => {
    const selectedNodeId = currentVisibleNode?.id;
    const svgElement = svgRef.current;
    if (!svgElement) {
      return;
    }
    const svg = d3.select<SVGSVGElement, unknown>(svgElement);

    const graph: any = new dagreD3.graphlib.Graph().setGraph({
      rankdir: "LR",
      nodesep: 14,
      ranksep: 44,
    });

    // Clear previous graph content
    svg.selectAll("*").remove();

    // If treeData is empty, stop execution
    if (!treeData || treeData.length === 0) {
      return;
    }

    // Force expand on first mount
    if (!hasInitializedRef.current && treeData.length > 0) {
      const rootNodeIds = treeData.map(getNodeId).filter(Boolean);
      const nodesToExpand = new Set(rootNodeIds);

      if (currentVisibleNode?.id) {
        const ancestors = findAncestorIds(treeData, currentVisibleNode.id);
        ancestors.forEach((ancestorId) => nodesToExpand.add(ancestorId));
      }

      setExpandedNodes(nodesToExpand);
      hasInitializedRef.current = true;
      return;
    }

    const render = new dagreD3.render();

    const svgGroup: any = svg.append("g");

    const openPath = new Set<string>(
      selectedNodeId
        ? [...findAncestorIds(treeData, selectedNodeId), selectedNodeId]
        : [],
    );

    // Draw the nodes
    for (let node of treeData) {
      onDrawNode(node, graph, openPath);
    }

    // Render the graph
    render(svgGroup, graph);

    // dagre ends an edge wherever it meets the node's box, often a corner.
    // Draw each from the right side of its node to the left side of the next.
    // (It drops the node widths once drawn, so they are read off the boxes.)
    const halfWidths = new Map<string, number>();
    svgGroup.selectAll("g.node").each(function (this: SVGGElement, id: string) {
      const box = this.querySelector("rect");
      halfWidths.set(id, (box?.getBBox().width ?? 0) / 2);
    });
    const link = d3
      .linkHorizontal<any, [number, number]>()
      .source((edge) => {
        const from = graph.node(edge.v);
        return [from.x + (halfWidths.get(edge.v) ?? 0), from.y];
      })
      .target((edge) => {
        const to = graph.node(edge.w);
        return [to.x - (halfWidths.get(edge.w) ?? 0), to.y];
      });
    svgGroup
      .selectAll("g.edgePath path.path")
      .attr("d", link)
      .attr("marker-end", null);

    svg
      .selectAll("g.node")
      .attr("data-node-id", (d) => graph.node(d).dataAttr["data-node-id"]);

    for (let node of treeData) {
      indicateHiddenNodes(node, svgGroup);
    }

    const zoom: any = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent(SCALE_EXTENT)
      .on("zoom", function (event) {
        svgGroup.attr("transform", event.transform);
        updateZoomState({
          translateX: event.transform.x,
          translateY: event.transform.y,
          scale: event.transform.k,
        }); // Save zoom state
      });

    svg.call(zoom);
    zoomRef.current = zoom;

    // Handle node click
    svg.selectAll("g.node").on("click", function () {
      const ontologyId = d3.select(this).datum() as string;
      handleNodeClick(ontologyId);
    });

    const svgWidth = svg.node()?.clientWidth || (window.innerWidth * 70) / 100;
    const svgHeight = svg.node()?.clientHeight || window.innerHeight;

    if (zoomStateRef.current.scale !== 0) {
      // Always restore zoom state if it exists to prevent recentering
      svg.call(
        zoom.transform,
        d3.zoomIdentity
          .translate(
            zoomStateRef.current.translateX,
            zoomStateRef.current.translateY,
          )
          .scale(zoomStateRef.current.scale),
      );
    } else if (selectedNodeId && graph.node(selectedNodeId)) {
      // Center on currentVisibleNode on first load
      const nodePosition = graph.node(selectedNodeId);
      const scale = OPEN_SCALE;
      const { translateX, translateY } = centerNodeTransform(
        svgWidth,
        svgHeight,
        nodePosition,
        scale,
      );

      svg.call(
        zoom.transform,
        d3.zoomIdentity.translate(translateX, translateY).scale(scale),
      );

      // Set initial zoom state
      updateZoomState({
        translateX: translateX,
        translateY: translateY,
        scale: scale,
      });
    } else {
      // Apply initial zoom only if there is no existing zoom state and no currentVisibleNode
      svg.call(
        zoom.transform,
        fitTransform(
          svgWidth,
          svgHeight,
          graph.graph().width,
          graph.graph().height,
        ),
      );
    }

    setGraph(graph);

    // Cleanup function to remove graph on unmount
    return () => {
      svg.selectAll("*").remove();
    };
  }, [
    currentVisibleNode?.id,
    centerNodeTransform,
    expandedNodes,
    findAncestorIds,
    getNodeId,
    handleNodeClick,
    indicateHiddenNodes,
    onDrawNode,
    setExpandedNodes,
    treeData,
    updateZoomState,
    fitTransform,
  ]);

  /** Glides the graph to the open node, at the zoom it is at. */
  const centerOpenNode = useCallback(
    (duration: number) => {
      const svgElement = svgRef.current;
      const nodeId = currentVisibleNode?.id;
      const nodePosition = nodeId && graph?.node(nodeId);
      if (!svgElement || !zoomRef.current || !nodePosition) return;
      const scale = zoomStateRef.current.scale || OPEN_SCALE;
      const { translateX, translateY } = centerNodeTransform(
        svgElement.clientWidth,
        svgElement.clientHeight,
        nodePosition,
        scale,
      );
      d3.select<SVGSVGElement, unknown>(svgElement)
        .transition()
        .duration(duration)
        .call(
          zoomRef.current.transform as any,
          d3.zoomIdentity.translate(translateX, translateY).scale(scale),
        );
    },
    [centerNodeTransform, currentVisibleNode?.id, graph],
  );

  useEffect(() => {
    const svgElement = svgRef.current;
    centerOpenNode(800);
    return () => {
      if (svgElement) d3.select(svgElement).interrupt();
    };
  }, [centerOpenNode]);

  const zoomBy = (factor: number) => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select<SVGSVGElement, unknown>(svgRef.current)
      .transition()
      .duration(200)
      .call(zoomRef.current.scaleBy as any, factor);
  };

  const fitGraph = () => {
    const svgElement = svgRef.current;
    if (!svgElement || !zoomRef.current || !graph) return;
    const { width, height: graphHeight } = graph.graph();
    d3.select<SVGSVGElement, unknown>(svgElement)
      .transition()
      .duration(350)
      .call(
        zoomRef.current.transform as any,
        fitTransform(
          svgElement.clientWidth,
          svgElement.clientHeight,
          width,
          graphHeight,
        ),
      );
  };

  const controls = [
    { label: "Zoom in", icon: AddRoundedIcon, onClick: () => zoomBy(ZOOM_STEP) },
    {
      label: "Zoom out",
      icon: RemoveRoundedIcon,
      onClick: () => zoomBy(1 / ZOOM_STEP),
    },
    { label: "Show the whole graph", icon: FitScreenRoundedIcon, onClick: fitGraph },
    {
      label: "Go to the open node",
      icon: MyLocationRoundedIcon,
      onClick: () => centerOpenNode(350),
    },
  ];
  const hasNodes = treeData.length > 0;

  return (
    <Box
      sx={{
        position: "relative",
        width: "100%",
        height,
        flex: height === "100%" ? 1 : undefined,
        minHeight: 0,
        overflow: "hidden",
        backgroundColor: palette.surface,
      }}
    >
      <Box
        component="svg"
        id="graphGroup"
        ref={svgRef}
        sx={{
          display: "block",
          width: "100%",
          height: "100%",
          cursor: "grab",
          "&:active": { cursor: "grabbing" },
          "& g.node > rect": { transition: "filter 120ms ease" },
          "& g.node:hover > rect": {
            filter:
              theme.palette.mode === "dark"
                ? "brightness(1.15)"
                : "brightness(0.97)",
          },
        }}
      />
      {hasNodes && (
        <Box
          role="toolbar"
          aria-label="Graph view"
          sx={{
            position: "absolute",
            right: 12,
            bottom: 12,
            display: "flex",
            p: "3px",
            borderRadius: "999px",
            border: "1px solid",
            borderColor: palette.controlBorder,
            backgroundColor: palette.controlFill,
          }}
        >
          {controls.map(({ label, icon: Icon, onClick }) => (
            <Tooltip key={label} title={label} placement="top">
              <IconButton
                size="small"
                aria-label={label}
                onClick={onClick}
                sx={{
                  width: 32,
                  height: 32,
                  color: "text.secondary",
                  "&:hover": { color: "text.primary" },
                }}
              >
                <Icon sx={{ fontSize: 19 }} />
              </IconButton>
            </Tooltip>
          ))}
        </Box>
      )}
    </Box>
  );
};

export default GraphView;
