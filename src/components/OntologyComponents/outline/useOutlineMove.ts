import { collection, doc, getDoc, getFirestore } from "firebase/firestore";
import { NODES } from "@components/lib/firestoreClient/collections";
import { recordLogs } from "@components/lib/utils/helpers";
import { Post } from "@components/lib/utils/Post";
import { pendingWrites } from "@components/lib/utils/pendingWrites";
import type { ICollection, INode, TreeData } from "@components/types/INode";
import { findNode, removeNode } from "../treeUtils";
import { toPageRows } from "./rows";
import type {
  OutlineOpenNode,
  OutlineRowData,
  OutlineViewProps,
  Row,
} from "./types";

/**
 * A row dropped somewhere else in the outline, while it is edited: shown
 * there at once, then saved. A reorder within a node's collections, or
 * between them, sorts the node's specializations; a drop under another node
 * moves the node there. A write that fails puts the outline back.
 */
export function useOutlineMove({
  editEnabled,
  user,
  nodes,
  treeData,
  setTreeData,
  onInstantTreeUpdate,
  currentVisibleNode,
  setCurrentVisibleNode,
  setSnackbarMessage,
  fetchNode,
  appName,
}: {
  editEnabled: boolean;
  user: { uname?: string } | null | undefined;
  nodes: Record<string, INode>;
  treeData: OutlineRowData[];
  setTreeData: (rows: OutlineRowData[]) => void;
  onInstantTreeUpdate: OutlineViewProps["onInstantTreeUpdate"];
  currentVisibleNode: OutlineOpenNode | null;
  setCurrentVisibleNode: OutlineViewProps["setCurrentVisibleNode"];
  setSnackbarMessage: (message: string) => void;
  fetchNode: OutlineViewProps["fetchNode"];
  appName: string;
}) {
  const db = getFirestore();
  const handleMove = async (args: {
    dragIds: string[];
    dragNodes: Row[];
    parentId: string | null;
    parentNode: Row | null;
    index: number;
  }) => {
    try {
      if (!editEnabled || !user?.uname) return;

      // Fetch from Firestore if the node isn't in the relatedNodes cache
      const ensureNodeDoc = async (nodeId: string): Promise<any | null> => {
        if (nodes[nodeId]) return nodes[nodeId];
        try {
          const snap = await getDoc(doc(collection(db, NODES), nodeId));
          if (!snap.exists()) return null;
          return { id: snap.id, ...snap.data() };
        } catch (e) {
          console.error("ensureNodeDoc failed for", nodeId, e);
          return null;
        }
      };

      const draggedNodes = args.dragNodes.map((node) => node.data);

      const fromParents: any = args.dragNodes.map(
        (node) =>
          node.parent?.data || { id: "root", name: "Root", nodeType: null },
      );
      const toParent: any = args.parentNode?.data || {
        id: "root",
        name: "Root",
        nodeType: null,
      };

      const differentNodeType = draggedNodes.some(
        (n) => n.nodeType !== toParent.nodeType,
      );

      if (
        differentNodeType ||
        toParent.id === "root" ||
        fromParents[0].id === "__REACT_ARBORIST_INTERNAL_ROOT__"
      ) {
        return;
      }

      // A collection can't be nested inside another collection — reject before
      // the instant edit so the tree doesn't briefly show the nesting.
      if (draggedNodes[0].category && toParent.category) {
        setSnackbarMessage(
          "Collections can't be placed inside another collection.",
        );
        return;
      }

      // Snapshot the tree (deep — the instant edit splices shared nested
      // children arrays) and the viewed node, so a rejected write rolls back.
      const prevTreeData: OutlineRowData[] = JSON.parse(
        JSON.stringify(treeData),
      );
      const prevVisible = currentVisibleNode;
      const revert = () => {
        setTreeData(prevTreeData);
        if (onInstantTreeUpdate) {
          onInstantTreeUpdate(() => toPageRows(prevTreeData));
        }
        if (prevVisible && setCurrentVisibleNode) {
          // A page that can set the open node gives the outline a full one.
          setCurrentVisibleNode((cur) =>
            cur && cur.id === prevVisible.id ? (prevVisible as INode) : cur,
          );
        }
      };

      // Local update for immediate visual feedback
      const newData = [...treeData];

      // Find dragged node's current visual position before removing it.
      // Match by tree `id` (unique): category rows all share the owning node's
      // `nodeId`, so matching on nodeId would resolve the wrong row.
      let draggedNodeVisualIndex = -1;
      if (args.parentNode?.children && args.dragNodes[0]) {
        for (let i = 0; i < args.parentNode.children.length; i++) {
          if (
            args.parentNode.children[i].data.id === args.dragNodes[0].data.id
          ) {
            draggedNodeVisualIndex = i;
            break;
          }
        }
      }

      // Remove node
      args.dragNodes.forEach((node) => {
        removeNode(newData, node.data.id);
      });

      // Calculate correct index for local update
      let localTargetIndex = args.index;
      if (args.parentNode?.children) {
        localTargetIndex = args.index;

        // When dragging down: removal shifts positions after the dragged node
        // When dragging up: removal doesn't affect positions before the dragged node
        if (
          draggedNodeVisualIndex >= 0 &&
          draggedNodeVisualIndex < args.index
        ) {
          localTargetIndex--; // adjust shift
        }
      }

      const targetParent = args.parentId
        ? findNode(newData, args.parentId)
        : { children: newData };

      args.dragNodes.forEach((node) => {
        targetParent?.children?.splice(localTargetIndex, 0, node.data);
      });
      setTreeData(newData);

      if (onInstantTreeUpdate) {
        onInstantTreeUpdate(() => toPageRows(newData));
      }

      // Collection reorder: sort endpoint
      if (draggedNodes[0].category) {
        // The owning node — args.parentId is a tree id, not the Firestore id.
        const parentNodeId = args.parentNode?.data?.nodeId;
        if (!parentNodeId) return;
        const nodeData = await ensureNodeDoc(parentNodeId);
        if (!nodeData) {
          revert();
          setSnackbarMessage("Could not load parent node; reorder not saved.");
          return;
        }
        const specializations: ICollection[] = JSON.parse(
          JSON.stringify(nodeData.specializations),
        );

        // Put the stored collections in the new visual order of the category
        // rows, keeping each collection's nodes as-is. "main" goes where its
        // direct children appear; any collection without a row is added at the
        // end so none are lost.
        const owningChildren = (targetParent?.children ||
          []) as OutlineRowData[];
        const order: string[] = [];
        let mainPlaced = false;
        for (const child of owningChildren) {
          if (child.category) {
            order.push((child.name || "").replace(/^\[|\]$/g, ""));
          } else if (!mainPlaced) {
            order.push("main");
            mainPlaced = true;
          }
        }
        const byName = new Map(
          specializations.map((c) => [c.collectionName, c]),
        );
        const newSpecializations: ICollection[] = [];
        for (const name of order) {
          const c = byName.get(name);
          if (c) {
            newSpecializations.push(c);
            byName.delete(name);
          }
        }
        for (const c of byName.values()) newSpecializations.push(c);

        if (setCurrentVisibleNode && currentVisibleNode?.id === parentNodeId) {
          setCurrentVisibleNode((prev) =>
            prev && prev.id === parentNodeId
              ? { ...prev, specializations: newSpecializations }
              : prev,
          );
        }

        pendingWrites.start(parentNodeId, "specializations");
        try {
          await Post("/nodes/hierarchy/sort", {
            nodeId: parentNodeId,
            side: "specializations",
            value: newSpecializations,
            sortType: "collections",
            ...(appName ? { appName } : {}),
          });
        } catch (error: any) {
          revert();
          setSnackbarMessage(
            `Failed to reorder collections: ${
              (typeof error === "string" ? error : error?.message) ||
              "Please try again."
            }`,
          );
          recordLogs({
            type: "error",
            error: JSON.stringify({
              name: error?.name,
              message: typeof error === "string" ? error : error?.message,
              stack: error?.stack,
            }),
            at: "handleMove/sort-collections",
          });
        } finally {
          pendingWrites.end(parentNodeId, "specializations");
        }
        return;
      }

      if (toParent.nodeId === fromParents[0].nodeId) {
        const nodeData = await ensureNodeDoc(toParent.nodeId);
        if (!nodeData) {
          revert();
          setSnackbarMessage("Could not load parent node; reorder not saved.");
          return;
        }

        let from = "main";
        if (fromParents[0].category) {
          from = fromParents[0].name.replace(/^\[|\]$/g, "");
        }
        let to = "main";
        if (toParent.category) {
          to = toParent.name.replace(/^\[|\]$/g, "");
        }

        const specializations: ICollection[] = JSON.parse(
          JSON.stringify(nodeData.specializations),
        );
        const fromCollectionIdx = specializations.findIndex(
          (s) => s.collectionName === from,
        );
        const toCollectionIdx = specializations.findIndex(
          (s) => s.collectionName === to,
        );
        if (fromCollectionIdx === -1 || toCollectionIdx === -1) {
          revert();
          return;
        }

        if (from === to) {
          // SAME COLLECTION REORDERING
          const currentIndex = specializations[
            fromCollectionIdx
          ].nodes.findIndex((n) => n.id === draggedNodes[0].nodeId);
          if (currentIndex === -1) {
            revert();
            return;
          }
          const [movedNode] = specializations[fromCollectionIdx].nodes.splice(
            currentIndex,
            1,
          );

          let visualIndex = -1;
          if (args.parentNode?.children) {
            for (let i = 0; i < args.parentNode.children.length; i++) {
              if (
                args.parentNode.children[i].data.nodeId ===
                draggedNodes[0].nodeId
              ) {
                visualIndex = i;
                break;
              }
            }
          }

          let categoryCount = 0;
          if (args.parentNode?.children) {
            for (
              let i = 0;
              i < args.index && i < args.parentNode.children.length;
              i++
            ) {
              const child = args.parentNode.children[i];
              if (child.data.category) {
                categoryCount++;
              }
            }
          }

          let firestoreSpliceIndex = args.index - categoryCount;
          if (visualIndex >= 0 && visualIndex < args.index) {
            firestoreSpliceIndex--; // dragging down is adjusted for shifted array
          }
          specializations[fromCollectionIdx].nodes.splice(
            firestoreSpliceIndex,
            0,
            movedNode,
          );
        } else {
          // CROSS COLLECTION
          specializations[fromCollectionIdx].nodes = specializations[
            fromCollectionIdx
          ].nodes.filter((n) => n.id !== draggedNodes[0].nodeId);

          let categoryCount = 0;
          if (args.parentNode?.children) {
            for (
              let i = 0;
              i < args.index && i < args.parentNode.children.length;
              i++
            ) {
              const child = args.parentNode.children[i];
              if (child.data.category) {
                categoryCount++;
              }
            }
          }
          const toFirestoreIndex = args.index - categoryCount;
          specializations[toCollectionIdx].nodes.splice(toFirestoreIndex, 0, {
            id: draggedNodes[0].nodeId,
            title: nodes[draggedNodes[0].nodeId]?.title ?? "",
          });
        }

        if (setCurrentVisibleNode && currentVisibleNode?.id === toParent.nodeId) {
          setCurrentVisibleNode((prev) =>
            prev && prev.id === toParent.nodeId
              ? { ...prev, specializations }
              : prev,
          );
        }

        pendingWrites.start(toParent.nodeId, "specializations");
        try {
          await Post("/nodes/hierarchy/sort", {
            nodeId: toParent.nodeId,
            side: "specializations",
            value: specializations,
            sortType: "elements",
            ...(appName ? { appName } : {}),
          });
        } catch (error: any) {
          revert();
          setSnackbarMessage(
            `Failed to reorder: ${
              (typeof error === "string" ? error : error?.message) ||
              "Please try again."
            }`,
          );
          recordLogs({
            type: "error",
            error: JSON.stringify({
              name: error?.name,
              message: typeof error === "string" ? error : error?.message,
              stack: error?.stack,
            }),
            at: "handleMove/sort-elements",
          });
        } finally {
          pendingWrites.end(toParent.nodeId, "specializations");
        }
        return;
      }

      // ── Cross-parent relocation → move endpoint ──
      const generalizationId = fromParents[0].nodeId;
      const specializationId = draggedNodes[0].nodeId;
      const toCollectionName = toParent.category
        ? toParent.name.replace(/^\[|\]$/g, "")
        : "main";

      pendingWrites.start(specializationId, "generalizations");
      try {
        await Post("/nodes/hierarchy/move", {
          nodeId: specializationId,
          fromParentId: generalizationId,
          toParentId: toParent.nodeId,
          toCollectionName,
          ...(appName ? { appName } : {}),
        });
        setSnackbarMessage(
          `Node${draggedNodes.length > 1 ? "s" : ""} has been moved to ${toParent.name}`,
        );
        // If the detail panel shows one of the affected nodes, refresh it —
        // the move changed its generalizations or specializations server-side.
        const viewedId = currentVisibleNode?.id;
        if (
          fetchNode &&
          setCurrentVisibleNode &&
          viewedId &&
          (viewedId === specializationId ||
            viewedId === generalizationId ||
            viewedId === toParent.nodeId)
        ) {
          const fresh = await fetchNode(viewedId, true);
          if (fresh) {
            setCurrentVisibleNode((cur) =>
              cur?.id === fresh.id ? fresh : cur,
            );
          }
        }
      } catch (error: any) {
        revert();
        setSnackbarMessage(
          `Failed to move "${nodes[specializationId]?.title ?? "node"}": ${
            (typeof error === "string" ? error : error?.message) ||
            "Please try again."
          }`,
        );
        recordLogs({
          type: "error",
          error: JSON.stringify({
            name: error?.name,
            message: typeof error === "string" ? error : error?.message,
            stack: error?.stack,
          }),
          at: "handleMove/move",
        });
      } finally {
        pendingWrites.end(specializationId, "generalizations");
      }
    } catch (error) {
      console.error(error);
    }
  };

  return handleMove;
}
