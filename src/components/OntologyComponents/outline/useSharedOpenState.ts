import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import {
  forEachRow,
  openMapFor,
  treeNodeKey,
  withKeyOpen,
} from "@components/lib/outline/expansion";
import { useStableCallback } from "./rows";
import type {
  OutlineInputRow,
  OutlineRowData,
  OutlineTree,
  OutlineViewProps,
  Row,
} from "./types";

const isLazy = (row: OutlineRowData) =>
  !!(row.outlineSpineOnly || row.outlineLoadChildren);

/**
 * Keeps the outline's open rows in the page's set of open keys, which the
 * graph reads and writes too (lib/outline/expansion), when the page gives
 * one; without it the outline keeps its open rows to itself.
 *
 * - The tree starts with the rows open whose key is in the set, so it comes
 *   back as it was left when its tab is shown again.
 * - Opening or closing a row, by the user or by the outline itself, updates
 *   the set (react-arborist reports both through onToggle).
 * - A row that arrives later, or another row of the same node, opens or
 *   closes to match the set. One that opens without its children loaded
 *   reads them.
 *
 * Not while a search filters the tree: react-arborist keeps a separate open
 * state for that.
 */
export function useSharedOpenState({
  treeRef,
  treeData,
  treeViewData,
  treeMounts,
  expandedNodes,
  setExpandedNodes,
  openLazyRow,
}: {
  treeRef: MutableRefObject<unknown>;
  treeData: OutlineRowData[];
  treeViewData: readonly OutlineInputRow[];
  /** Changes each time react-arborist mounts a new tree. */
  treeMounts: number;
  expandedNodes: OutlineViewProps["expandedNodes"];
  setExpandedNodes: OutlineViewProps["setExpandedNodes"];
  openLazyRow: (node: Row) => void;
}) {
  const getTree = () => treeRef.current as OutlineTree | null | undefined;

  // Read once, when the tree is made: react-arborist takes no later value.
  const [initialOpenState] = useState(() =>
    expandedNodes ? openMapFor(treeViewData, expandedNodes) : undefined,
  );

  // Every row by id, shown or not. react-arborist's tree.get finds only the
  // rows on screen, as of its last render: when the outline opens the rows
  // down to a node at once, each row under one it has just opened is not
  // there yet, and its key would never reach the set (which then closes it
  // again).
  const rowsById = useMemo(() => {
    const byId = new Map<string, OutlineRowData>();
    forEachRow(treeData, (row) => byId.set(row.id, row));
    return byId;
  }, [treeData]);

  const onToggle = useStableCallback((id: string) => {
    if (!setExpandedNodes) return;
    const tree = getTree();
    if (!tree || tree.isFiltered) return;
    const row = rowsById.get(id);
    if (!row || row.isLoadingPlaceholder) return;
    const open = tree.isOpen(id);
    setExpandedNodes((previous) =>
      withKeyOpen(previous, treeNodeKey(row), open),
    );
  });

  useEffect(() => {
    if (!expandedNodes) return;
    const tree = getTree();
    if (!tree || tree.isFiltered) return;
    const toLoad: string[] = [];
    forEachRow(treeData, (row) => {
      if (row.isLoadingPlaceholder) return;
      const open = expandedNodes.has(treeNodeKey(row));
      // Opening and closing go by id, whether or not the tree has the row
      // yet; each reports through onToggle, which finds the set as it is.
      if (open !== tree.isOpen(row.id)) {
        if (open) tree.open(row.id);
        else tree.close(row.id);
      }
      if (open && isLazy(row)) toLoad.push(row.id);
    });
    if (toLoad.length === 0) return;
    // The rows themselves, which react-arborist has after it lays out the
    // data: on the next frame.
    const frame = requestAnimationFrame(() => {
      for (const id of toLoad) {
        const node = getTree()?.get(id);
        if (node?.isOpen && isLazy(node.data)) openLazyRow(node);
      }
    });
    return () => cancelAnimationFrame(frame);
    // getTree reads a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedNodes, treeData, treeMounts, openLazyRow]);

  return { initialOpenState, onToggle };
}
