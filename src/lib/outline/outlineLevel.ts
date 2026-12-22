/**
 * One level of the outline as the server sends it: the node whose row is
 * opened and its children, cut down to what the outline's rows are built
 * from (buildOneLevelFromSpecializations). A node document also carries its
 * properties, text and history, which the rows never show.
 *
 * Read by both the server, which builds it, and the browser.
 */
import { UNCLASSIFIED_COLLECTION } from "@components/lib/CONSTANTS";
import type { ICollection } from "@components/types/INode";

/** The fields of a node document a level is built from; the server reads
 * no others. */
export const OUTLINE_FIELDS = [
  "title",
  "nodeType",
  "unclassified",
  "oNetTask",
  "specializations",
  "deleted",
  "appName",
] as const;

type OutlineDocBase = {
  id: string;
  title: string;
  nodeType: string;
  unclassified?: true;
  oNetTask?: true;
};

/** The opened node: its collections, each link only its id and title. */
export type OutlineParent = OutlineDocBase & { specializations: ICollection[] };

/** A child: how many children it lists, in place of the lists. */
export type OutlineChild = OutlineDocBase & { childCount: number };

export type OutlineLevel = { node: OutlineParent; children: OutlineChild[] };

/** A node document as read, with its id. */
export type RawNode = { id: string; [field: string]: any };

const base = (doc: RawNode): OutlineDocBase => ({
  id: doc.id,
  title: typeof doc.title === "string" ? doc.title : "",
  nodeType: typeof doc.nodeType === "string" ? doc.nodeType : "",
  ...(doc.unclassified && { unclassified: true as const }),
  ...(doc.oNetTask && { oNetTask: true as const }),
});

const collectionsOf = (doc: RawNode): ICollection[] =>
  Array.isArray(doc.specializations) ? doc.specializations : [];

/** Whether a document may be shown in this ontology's outline. */
export const isListable = (doc: RawNode | undefined, appName: string) =>
  !!doc && !doc.deleted && doc.appName === appName;

/**
 * The children a level lists. An unclassified bucket lists none, and a
 * node's unclassified collection is left out: either can hold tens of
 * thousands of nodes, which the outline never lists (the path child under
 * one is placed by the path itself).
 */
export function outlineChildIds(parent: RawNode): string[] {
  if (parent.unclassified) return [];
  const ids = new Set<string>();
  for (const collection of collectionsOf(parent)) {
    if (collection.collectionName === UNCLASSIFIED_COLLECTION) continue;
    for (const link of collection.nodes || []) if (link?.id) ids.add(link.id);
  }
  return [...ids];
}

/**
 * Builds a level from the opened node and the children read for it, keyed
 * by id. Links to children that are deleted, or in another ontology, are
 * left out; a child that could not be read is kept, as the outline shows a
 * placeholder for it.
 */
export function outlineLevel(
  parent: RawNode,
  childById: Record<string, RawNode | undefined>,
  appName: string,
): OutlineLevel {
  const listed = new Set(outlineChildIds(parent));
  // The unclassified collection stays, empty, as the browser's own read
  // leaves it: the path child placed under it still finds its row.
  const specializations: ICollection[] = parent.unclassified
    ? []
    : collectionsOf(parent).map((collection) => ({
        collectionName: collection.collectionName,
        nodes:
          collection.collectionName === UNCLASSIFIED_COLLECTION
            ? []
            : (collection.nodes || [])
                .filter((link) => {
                  if (!link?.id || !listed.has(link.id)) return false;
                  const child = childById[link.id];
                  return !child || isListable(child, appName);
                })
                .map((link) => ({
                  id: link.id,
                  ...(typeof link.title === "string" && { title: link.title }),
                })),
      }));

  const children: OutlineChild[] = [];
  for (const id of listed) {
    const child = childById[id];
    if (!child || !isListable(child, appName)) continue;
    children.push({
      ...base(child),
      childCount: collectionsOf(child).reduce(
        (total, collection) => total + (collection.nodes || []).length,
        0,
      ),
    });
  }
  return { node: { ...base(parent), specializations }, children };
}
