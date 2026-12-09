import type { NodeData, User } from "./types";

/**
 * Who may open and change a node's text. Mirrors the app:
 * - `src/lib/review/access.ts`: ontologies only some accounts may open (a
 *   test in the app checks that the two lists match);
 * - `src/pages/Ontology.tsx` and `Node.tsx`: a locked node is read-only for
 *   anyone who cannot manage locks, and an O*Net node is read-only.
 */

const AI_SKILLS_TEAM = ["1man", "ouhrac", "soethant"];

/** Ontologies, by app id, that only the accounts listed may open. */
export const RESTRICTED_ONTOLOGIES: Record<string, readonly string[]> = {
  "final-hierarchy-and-development-copy": AI_SKILLS_TEAM,
};

export const canOpenOntology = (
  appName: string | undefined,
  uname: string | undefined,
): boolean =>
  !(
    typeof appName === "string" &&
    Object.prototype.hasOwnProperty.call(RESTRICTED_ONTOLOGIES, appName)
  ) ||
  (typeof uname === "string" &&
    RESTRICTED_ONTOLOGIES[appName as string]!.includes(uname));

export type Access = "none" | "read" | "write";

export function accessFor(
  user: User | null,
  node: NodeData | null,
): Access {
  if (!user || !node) return "none";
  if (!canOpenOntology(node.appName, user.uname)) return "none";
  if (node.deleted) return "read";
  if (node.oNetTask) return "read";
  if (node.locked && !user.manageLock) return "read";
  return "write";
}
