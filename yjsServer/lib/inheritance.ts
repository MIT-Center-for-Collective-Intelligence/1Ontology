import type { NodeData } from "./types";

/**
 * What breaking a field's inheritance writes, as the app does it in
 * `updateInheritance` (src/lib/utils/helpers.ts): the node stops inheriting
 * the field, and the specializations below it that inherit the field now
 * inherit it from this node.
 *
 * A specialization takes the new source when the property's inheritance type
 * on its generalization is "alwaysInherit", or "inheritUnlessAlreadyOverRidden"
 * while the specialization still inherits it. "neverInherit" and the "parts"
 * property are skipped, and the walk goes on below the specializations that
 * took it.
 */

const DEFAULT_TYPE = "inheritUnlessAlreadyOverRidden";

/** One write breaking the inheritance, for one node. */
export interface InheritanceWrite {
  nodeId: string;
  ref: string | null;
  title: string;
}

export function specializationIds(node: NodeData | null): string[] {
  if (!node || !Array.isArray(node.specializations)) return [];
  return node.specializations
    .flatMap((c) => (Array.isArray(c && c.nodes) ? c.nodes : []))
    .map((n) => (n ? n.id : undefined))
    .filter((id): id is string => typeof id === "string" && !!id);
}

/**
 * The writes, as [{ nodeId, ref, title }]: the node itself first, with a
 * null ref and an empty title.
 */
export async function planInheritanceBreak({
  nodeId,
  property,
  getNode,
}: {
  nodeId: string;
  property: string;
  getNode: (id: string) => Promise<NodeData | null>;
}): Promise<InheritanceWrite[]> {
  const root = await getNode(nodeId);
  if (!root) return [];
  const writes: InheritanceWrite[] = [{ nodeId, ref: null, title: "" }];
  if (property === "parts") return writes;
  const title = typeof root.title === "string" ? root.title : "";
  const seen = new Set([nodeId]);

  const walk = async (parent: NodeData): Promise<void> => {
    const type =
      (parent.inheritance &&
        parent.inheritance[property] &&
        parent.inheritance[property]!.inheritanceType) ||
      DEFAULT_TYPE;
    if (type === "neverInherit") return;
    for (const id of specializationIds(parent)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const node = await getNode(id);
      if (!node) continue;
      const inherits =
        !!node.inheritance &&
        !!node.inheritance[property] &&
        node.inheritance[property]!.ref != null;
      const takes =
        (type === DEFAULT_TYPE && inherits) || type === "alwaysInherit";
      if (!takes) continue;
      writes.push({ nodeId: id, ref: nodeId, title });
      await walk(node);
    }
  };
  await walk(root);
  return writes;
}
