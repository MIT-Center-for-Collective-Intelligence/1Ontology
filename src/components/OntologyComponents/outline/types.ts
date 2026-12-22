import type { MutableRefObject } from "react";
import type { NodeApi, TreeApi } from "react-arborist";
import type { INode, TreeData } from "@components/types/INode";
import type { RowAlign } from "@components/lib/outline/scroll";

/** A row as the outline is given it: the page's TreeData, or the clusters
 * page's rows, which have no node type. */
export type OutlineInputRow = Omit<TreeData, "nodeType" | "children"> & {
  nodeType?: string;
  children?: OutlineInputRow[];
  /** A collection row that highlights when its node is open (clusters). */
  highlightWhenActive?: boolean;
};

/** A row as the outline draws it. */
export interface OutlineRowData extends TreeData {
  children?: OutlineRowData[];
  /** A grey bar shown while the row's parent reads its children. */
  isLoadingPlaceholder?: boolean;
  /** A row for a skill whose proposal belongs to this row's parent node;
   * added at render time, not part of the stored tree. Its nodeId is the
   * skill's proposal id, whose temporary node it opens. */
  skillRow?: boolean;
  highlightWhenActive?: boolean;
}

export type Row = NodeApi<OutlineRowData>;
export type OutlineTree = TreeApi<OutlineRowData>;

/** The node the page shows: what the outline reads of it. */
export type OutlineOpenNode = {
  id: string;
  title?: string;
  primaryParentId?: string | null;
  /** A skill's proposal, shown as a temporary node. */
  _skillProposal?: unknown;
};

export type OutlineViewProps = {
  treeViewData: readonly OutlineInputRow[];
  setSnackbarMessage: (message: string) => void;
  /** Node documents the page has read, by id. */
  nodes: Record<string, INode>;
  currentVisibleNode: OutlineOpenNode | null;
  setCurrentVisibleNode?: (update: (previous: INode | null) => INode | null) => void;
  fetchNode?: (nodeId: string, force?: boolean) => Promise<INode | null>;
  /** Opens the node of a row the user picked. A method, so a page may take
   * its own kind of row. */
  onOpenNodesTree(nodeId: string, title?: string, row?: OutlineInputRow): void;
  treeRef: MutableRefObject<TreeApi<TreeData> | null | undefined>;
  treeType?: string;
  specializationNumsUnder: { [key: string]: number };
  appName: string;
  onInstantTreeUpdate?: (
    updateFn: (treeData: TreeData[]) => TreeData[],
  ) => void;
  /** Reads a lazy row's children into the tree. False when it has none to
   * show after all; the row then closes. */
  onOutlineNodeOpen?: (node: { data: TreeData }) => Promise<boolean | void>;
  /** Reads a closed row's children ahead, when the pointer or the keyboard
   * focus rests on it, so opening it shows them at once. */
  onOutlineNodePrefetch?: (row: TreeData) => void;
  /** A row the user opens whose children are loaded: the page may read them
   * again, if they were read a while ago, so that others' changes show. */
  onOutlineNodeRefresh?: (row: TreeData) => void;
  nodesWithComments?: Set<string>;
  searchTerm?: string;
  selectAlign?: RowAlign;
  /** Shows a "copy title" button on hovered rows (and on the selected row). */
  showCopyButton?: boolean;
  expandAncestorCategories?: boolean;
  pulse?: { nodeId: string; key: number } | null;
  /** The node the outline is on its way to, while it or its path loads. */
  pendingNodeId?: string | null;
  /** The keys of the open rows, shared with the graph (lib/outline/expansion).
   * Without them the outline keeps its open rows to itself. */
  expandedNodes?: Set<string>;
  setExpandedNodes?: (update: (previous: Set<string>) => Set<string>) => void;
};

/** What a row does when it is used. These keep one identity. */
export type RowActions = {
  toggle: (node: Row) => void;
  hoverStart: (node: Row) => void;
  hoverEnd: () => void;
  /** Whether a row appearing now under `parentId` fades in. */
  isEntering: (parentId: string | undefined) => boolean;
};

/** What the rows show that is not in their data. */
export type RowState = {
  activeNodeId: string | null;
  pulse: { nodeId: string; key: number } | null;
  loadingIds: Set<string>;
  nodesWithComments: Set<string>;
  specializationNumsUnder: { [key: string]: number };
  showCopyButton: boolean;
  actions: RowActions;
};
