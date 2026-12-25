/**
 * Who may use the proposal review, and the ontologies only some accounts may
 * open: by uname (the id of each one's `users` document). The API refuses
 * everyone else, and the app shows them none of it. Read by both the server
 * and the browser.
 */

/** The accounts behind the AI-skills work. */
const AI_SKILLS_TEAM: readonly string[] = ["1man", "ouhrac", "soethant"];

export const PROPOSAL_REVIEWERS: readonly string[] = AI_SKILLS_TEAM;

export const canReviewProposals = (uname?: string | null): boolean =>
  typeof uname === "string" && PROPOSAL_REVIEWERS.includes(uname);

/** Ontologies, by app id, that only the accounts listed may open. */
export const RESTRICTED_ONTOLOGIES: Readonly<
  Record<string, readonly string[]>
> = {
  "final-hierarchy-and-development-copy": AI_SKILLS_TEAM,
};

export const sanitizeCollectionName = (title: string) => {
  return (
    title
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9._-]/g, "")
      .replace(/^[-_.]+/, "")
      .replace(/[-_.]+$/, "")
      .slice(0, 512) || "default_collection"
  );
};

export const isRestrictedOntology = (appName?: string | null): boolean =>
  typeof appName === "string" &&
  Object.prototype.hasOwnProperty.call(
    RESTRICTED_ONTOLOGIES,
    sanitizeCollectionName(appName),
  );

/** Whether this account may open the ontology: any account may open one
 * that is not restricted. */
export const canOpenOntology = (
  appName?: string | null,
  uname?: string | null,
): boolean =>
  !isRestrictedOntology(appName) ||
  (typeof uname === "string" &&
    RESTRICTED_ONTOLOGIES[sanitizeCollectionName(appName as string)].includes(
      uname,
    ));
