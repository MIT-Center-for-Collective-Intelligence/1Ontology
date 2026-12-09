import type { Logger, SearchIndex } from "./types";

/**
 * Asks the app to update a node in the search index after its title or
 * description changed, through the same endpoint the app uses
 * (/api/triggerChroma). APP_URL is the app's address, for example
 * https://ontology.example.org; without it nothing is reindexed.
 */
export function createSearchIndex({
  appUrl,
  getSecret,
  logger = console,
  fetchImpl = globalThis.fetch,
}: {
  appUrl?: string;
  /** The secret the app's reindex endpoint checks. */
  getSecret?: () => Promise<string>;
  logger?: Logger;
  fetchImpl?: typeof fetch;
}): SearchIndex | null {
  if (!appUrl) return null;
  const endpoint = `${appUrl.replace(/\/+$/, "")}/api/triggerChroma`;
  return {
    async reindex(nodeId) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (getSecret) headers["x-reindex-secret"] = await getSecret();
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({ nodeId, update: true }),
      });
      if (!response.ok)
        logger.warn(`reindex of ${nodeId} answered ${response.status}`);
    },
  };
}
