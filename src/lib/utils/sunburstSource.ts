/**
 * The nodes the sunburst reads, as it keeps them: cut down to what it shows,
 * and for a short time only, so that edits other people make show.
 */
import { UNCLASSIFIED_COLLECTION } from "@components/lib/CONSTANTS";
import type { INode } from "@components/types/INode";

/** What the sunburst reads of a node: its title, its children's ids and its
 * parents' ids. */
export type BurstSource = Pick<
  INode,
  "id" | "title" | "unclassified" | "specializations" | "generalizations"
>;

const linkIds = (collections: INode["specializations"] | undefined) =>
  (collections || []).map((collection) => ({
    collectionName: collection.collectionName,
    nodes: (collection.nodes || [])
      .filter((link) => !!link?.id)
      .map((link) => ({ id: link.id })),
  }));

/** A node cut down to what the sunburst reads. An unclassified collection,
 * which can list tens of thousands of nodes, is dropped: it is never shown. */
export const toBurstSource = (node: INode): BurstSource => ({
  id: node.id,
  title: node.title,
  ...(node.unclassified && { unclassified: true }),
  specializations: linkIds(
    (node.specializations || []).filter(
      (collection) => collection.collectionName !== UNCLASSIFIED_COLLECTION,
    ),
  ),
  generalizations: linkIds(node.generalizations),
});

/** How long a node read for the sunburst is used before it is read again: a
 * change someone makes to it shows within this long. */
export const NODE_CACHE_TTL_MS = 60_000;
/** How many nodes the sunburst keeps, each as a BurstSource. */
export const NODE_CACHE_MAX_ENTRIES = 2_000;
