/**
 * Which field a connection edits. The browser connects to
 * `/ws/<nodeId>-<property>?nodeId=…&property=…&type=structured&token=…`.
 * The room name keeps the old `<nodeId>-<property>` form; the explicit
 * `nodeId` and `property` parameters make it unambiguous, and the name is
 * only split at its first "-" for clients that do not send them.
 */

const MAX_PROPERTY_LENGTH = 200;

/** What a connection URL names. */
export interface RoomTarget {
  name: string;
  nodeId: string;
  property: string;
  structured: boolean;
  token: string;
  /** The browser's Yjs client id, sent so the server can bind it before
   * the first sync even when the catch-up arrives before awareness. */
  clientId: number | null;
}

const safeDecode = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

/** The field a connection URL names, or null when it names none. */
export function parseConnectionUrl(url: string | undefined): RoomTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(url || "", "http://localhost");
  } catch {
    return null;
  }
  let path = parsed.pathname.replace(/^\/+/, "");
  if (path.startsWith("ws/")) path = path.slice(3);
  const name = safeDecode(path);
  if (!name) return null;

  const params = parsed.searchParams;
  let nodeId = params.get("nodeId");
  let property = params.get("property");
  if (!nodeId || !property) {
    const dash = name.indexOf("-");
    if (dash <= 0) return null;
    nodeId = name.slice(0, dash);
    property = name.slice(dash + 1);
  }
  if (`${nodeId}-${property}` !== name) return null;
  if (!nodeId || !property || property.length > MAX_PROPERTY_LENGTH)
    return null;
  // A Firestore document id cannot hold a slash.
  if (nodeId.includes("/")) return null;
  const rawClient = params.get("clientId");
  const clientId =
    rawClient && /^\d{1,15}$/.test(rawClient) ? Number(rawClient) : null;

  return {
    name,
    nodeId,
    property,
    structured: params.get("type") === "structured",
    token: params.get("token") || "",
    clientId,
  };
}

/** The id of the document that keeps a room's Yjs state. */
export const stateKey = (nodeId: string, property: string): string =>
  `${nodeId}-${encodeURIComponent(property)}`;
