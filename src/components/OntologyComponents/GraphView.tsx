import React, { useCallback, useEffect, useRef, useState } from "react";
import * as d3 from "d3";
import dagreD3 from "dagre-d3";
import { TreeData } from "@components/types/INode";
import {
  ONET_ACTIVE_FILL,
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
  /** SVG height; defaults to 1000px. Pass "100%" to fill the parent. */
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

const SVG_HEIGHT = 1000;
const NODE_RADIUS = 25;
const ACTIVE_NODE_FILL = "#87D37C";
const CATEGORY_NODE_FILL = "#ffbe48";
const DEFAULT_NODE_FILL = "white";
const DEFAULT_STROKE = "black";
const ACTIVE_STROKE = "white";
const EDGE_COLOR = "orange";
const INDICATOR_BG = "#1f2937";
const INDICATOR_BORDER = "#e5e7eb";
const INDICATOR_TEXT = "#f9fafb";
const INDICATOR_RADIUS = 9;

const GraphView = ({
  treeData,
  expandedNodes,
  setExpandedNodes,
  onOpenNodeDagre,
  currentVisibleNode,
  maxLabelChars,
  height = SVG_HEIGHT,
  maxFitScale,
  oNetTaskColor,
}: GraphViewProps) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [graph, setGraph] = useState<any>(null);
  const [zoomState, setZoomState] = useState<GraphZoomState>({
    translateX: 0,
    translateY: 0,
    scale: 0,
  });
  const zoomStateRef = useRef(zoomState);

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
    setZoomState(nextZoomState);
  }, []);

  /** O*NET tasks get an orange border and text, not a colored fill. */
  const isONetNode = useCallback(
    (node: TreeData) =>
      !!oNetTaskColor && !node.category && !!node.oNetTask,
    [oNetTaskColor],
  );

  const getNodeFill = useCallback(
    (node: TreeData, nodeId: string): string => {
      // Program green leaves dark-orange text only 1.6:1; the active O*NET
      // task gets a pale orange fill instead.
      if (currentVisibleNode?.id === nodeId) {
        return isONetNode(node) ? ONET_ACTIVE_FILL : ACTIVE_NODE_FILL;
      }
      return node.category ? CATEGORY_NODE_FILL : DEFAULT_NODE_FILL;
    },
    [currentVisibleNode?.id, isONetNode],
  );

  /** O*NET tasks get bold dark-orange text, on white or the active fill. */
  const getLabelStyle = useCallback(
    (node: TreeData): string =>
      isONetNode(node)
        ? `fill: ${ONET_TEXT_COLOR}; font-weight: 700; cursor: pointer;`
        : "fill: black; cursor: pointer;",
    [isONetNode],
  );

  const getNodeStyle = useCallback(
    (node: TreeData, nodeId: string): string => {
      const onet = isONetNode(node);
      const active = currentVisibleNode?.id === nodeId;
      const strokeColor = onet
        ? oNetTaskColor
        : active
          ? ACTIVE_STROKE
          : DEFAULT_STROKE;
      const strokeWidth = onet ? (active ? 2.5 : 1.5) : 0.1;
      return `fill: ${getNodeFill(node, nodeId)}; stroke: ${strokeColor}; stroke-width: ${strokeWidth}px; cursor: pointer;`;
    },
    [currentVisibleNode?.id, getNodeFill, isONetNode, oNetTaskColor],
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
      const translateX = svgWidth / 2 - nodePosition.x * scale;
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
    function drawNode(node: TreeData, graphRef: any) {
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
          labelStyle: getLabelStyle(node), // Set style for the node label.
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
          drawNode(childNode, graphRef);

          const childNodeId = getNodeId(childNode);
          // Add an edge between the current node and the child-node  with specified properties.
          graphRef.setEdge(nodeId, childNodeId, {
            curve: d3.curveBasis, // Use a B-spline curve for the edge.
            style: `stroke: ${EDGE_COLOR}; stroke-opacity: 1; fill: none;`, // Set style for the edge.
            arrowheadStyle: `fill: ${EDGE_COLOR}`, // Set style for the arrowhead.
            minlen: 2, // Set minimum length for the edge.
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
          const indicatorText = `${childCount}▸`;
          const indicatorTooltipText = `This ${node.category ? "collection" : "node"} has ${childCount === 1 ? "a" : childCount} specialization${childCount > 1 ? "s" : ""} under it. Click to expand.`;

          const indicatorGroup = nodeSelection
            .append("g")
            .attr("class", "child-indicator")
            .attr("transform", `translate(${nodeXPosition + 14}, 0)`)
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
            .append("circle")
            .attr("r", INDICATOR_RADIUS)
            .attr("fill", INDICATOR_BG)
            .attr("stroke", INDICATOR_BORDER)
            .attr("stroke-width", 1);

          indicatorGroup
            .append("text")
            .attr("text-anchor", "middle")
            .attr("dy", "0.35em")
            .attr("fill", INDICATOR_TEXT)
            .attr("font-size", "10px")
            .attr("font-weight", "700")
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
    [expandedNodes, getNodeId, toggleExpandedNode],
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

    // Draw the nodes
    for (let node of treeData) {
      onDrawNode(node, graph);
    }

    // Render the graph
    render(svgGroup, graph);

    svg
      .selectAll("g.node")
      .attr("data-node-id", (d) => graph.node(d).dataAttr["data-node-id"]);

    for (let node of treeData) {
      indicateHiddenNodes(node, svgGroup);
    }

    const zoom: any = d3
      .zoom<SVGSVGElement, unknown>()
      .on("zoom", function (event) {
        svgGroup.attr("transform", event.transform);
        updateZoomState({
          translateX: event.transform.x,
          translateY: event.transform.y,
          scale: event.transform.k,
        }); // Save zoom state
      });

    svg.call(zoom);

    // Handle node click
    svg.selectAll("g.node").on("click", function () {
      const ontologyId = d3.select(this).datum() as string;
      handleNodeClick(ontologyId);
    });

    const svgWidth = svg.node()?.clientWidth || (window.innerWidth * 70) / 100;
    const svgHeight = svg.node()?.clientHeight || SVG_HEIGHT;
    const graphWidth = graph.graph().width + 50;
    const graphHeight = graph.graph().height + 50;

    const zoomScale = Math.min(
      svgWidth / graphWidth,
      svgHeight / graphHeight,
      maxFitScale ?? Infinity,
    );
    const defaultTranslateX = (svgWidth - graphWidth * zoomScale) / 2;
    const defaultTranslateY = (svgHeight - graphHeight * zoomScale) / 2;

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
      const scale = 1;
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
        d3.zoomIdentity
          .translate(defaultTranslateX, defaultTranslateY)
          .scale(zoomScale),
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
    maxFitScale,
  ]);

  useEffect(() => {
    const nodeId = currentVisibleNode?.id;
    if (graph && nodeId) {
      if (graph.node(nodeId)) {
        const nodePosition = graph.node(nodeId);
        const svg = d3.select<SVGSVGElement, unknown>(svgRef.current!);
        const svgGroup = svg.select("g");

        const svgWidth = svg.node()?.clientWidth || 0;
        const svgHeight = svg.node()?.clientHeight || 0;

        // Use current zoom state scale if available, otherwise default to 1
        const scale =
          zoomStateRef.current.scale !== 0 ? zoomStateRef.current.scale : 1;
        const { translateX, translateY } = centerNodeTransform(
          svgWidth,
          svgHeight,
          nodePosition,
          scale,
        );

        const zoomTranslate = d3.zoomIdentity
          .translate(translateX, translateY)
          .scale(scale);

        // Create zoom behavior
        const zoom = d3.zoom().on("zoom", function (event) {
          svgGroup.attr("transform", event.transform);
          updateZoomState({
            translateX: event.transform.x,
            translateY: event.transform.y,
            scale: event.transform.k,
          });
        });

        const transition = svg
          .transition()
          .duration(800)
          .call(zoom.transform as any, zoomTranslate);

        transition.on("end", () => {
          updateZoomState({
            translateX: translateX,
            translateY: translateY,
            scale: scale,
          });
        });

        return () => {
          svg.interrupt();
        };
      }
    }
    return;
  }, [centerNodeTransform, currentVisibleNode?.id, graph, updateZoomState]);

  return <svg id="graphGroup" ref={svgRef} width="100%" height={height} />;
};

export default GraphView;
