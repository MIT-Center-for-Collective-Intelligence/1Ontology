import { useCallback, useRef } from "react";
import type { OutlineInputRow, OutlineRowData, OutlineTree } from "./types";

/** How many rows to show while a node's children load: one per child, and
 * one per collection that is not `main` (a category row). */
export const loadingCountFor = (parent: any): number => {
  if (!parent?.specializations?.length) return 1;
  let count = 0;
  for (const collection of parent.specializations) {
    if (collection.collectionName && collection.collectionName !== "main")
      count += 1;
    else count += (collection.nodes || []).length;
  }
  return Math.max(1, count);
};

export const loadingPlaceholderRows = (
  treeId: string,
  nodeId: string,
  count: number,
): OutlineRowData[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${treeId}-loading-${i + 1}`,
    nodeId: `${nodeId}-loading-${i + 1}`,
    name: "",
    nodeType: "loading",
    category: false,
    isLoadingPlaceholder: true,
  }));

/** A row added at render time for a proposal, not a node of the tree. */
export const isProposalRow = (d: OutlineRowData) => !!d.skillRow;

/** The same skill can reach the outline through more than one proposal or
 * parent row, and as a node left in the ontology: keep one row, the
 * temporary one the proposal opens, and never two. */
export const dedupeSkillRows = (
  nodes: OutlineRowData[],
  openedId?: string,
): OutlineRowData[] => {
  const bySkill = new Map<string, OutlineRowData>();
  const removed = new Set<OutlineRowData>();
  const isSkill = (row: OutlineRowData) =>
    !!row.skillRow || !!row.name?.startsWith("(AI skill)");
  const visit = (rows: OutlineRowData[]) => {
    for (const row of rows) {
      if (isSkill(row)) {
        const key = row.name
          .replace(/^\(AI skill\)\s*/, "")
          .replace(/[\s​-‍﻿]+/g, "")
          .toLowerCase();
        const prev = bySkill.get(key);
        if (!prev) bySkill.set(key, row);
        else {
          const keepRow =
            (!!row.skillRow && !prev.skillRow) ||
            (row.nodeId === openedId && prev.nodeId !== openedId);
          if (keepRow) {
            removed.add(prev);
            bySkill.set(key, row);
          } else removed.add(row);
        }
      }
      if (row.children) visit(row.children);
    }
  };
  visit(nodes);
  const prune = (rows: OutlineRowData[]): OutlineRowData[] =>
    rows
      .map((row) => {
        if (row.children) row.children = prune(row.children);
        return row;
      })
      .filter((row) => !removed.has(row));
  return prune(nodes);
};

/** The rows as the outline draws them: copies, each with a children array
 * (empty for a leaf) so react-arborist takes every row as a drop target.
 * A row without a node type (the clusters page) gets an empty one. */
export const toOutlineRows = (
  data: readonly OutlineInputRow[],
): OutlineRowData[] =>
  data.map((node) => ({
    ...node,
    nodeType: node.nodeType ?? "",
    children: node.children ? toOutlineRows(node.children) : [],
  }));

/** The rows as the page keeps them: without the outline's placeholder
 * rows. */
export const toPageRows = (data: OutlineRowData[]): OutlineRowData[] =>
  data
    .filter((node) => !node.isLoadingPlaceholder)
    .map(({ children, ...rest }) => ({
      ...rest,
      children: children ? toPageRows(children) : undefined,
    }));

/**
 * A function with one identity for the life of the component that always
 * runs the latest `fn`. react-arborist rebuilds its whole node tree, and
 * re-renders every row, whenever a prop it gets changes identity, so the
 * callbacks given to it must not change.
 */
export function useStableCallback<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** TreeApi.select() also jumps the list to the row at once. The outline
 * glides there itself, so it selects with that jump turned off. */
export function selectWithoutScroll(tree: OutlineTree, treeId: string) {
  tree.openParents(treeId);
  const api = tree as any;
  api.scrollTo = () => undefined;
  try {
    tree.select(treeId);
  } finally {
    delete api.scrollTo;
  }
}
