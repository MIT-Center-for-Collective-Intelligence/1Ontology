import { getIdToken } from "@components/lib/firestoreClient/auth";
import type { INode } from "@components/types/INode";
import type { OutlineLevel } from "./outlineLevel";

/** A level as the outline's builders read it: the opened node, and its
 * children's documents by id. From the server they carry only the fields the
 * builders read (lib/outline/outlineLevel). */
export type OutlineChildren = {
  full: INode;
  childDocs: Record<string, INode>;
};

const request = (url: string, token: string) =>
  fetch(url, { headers: { Authorization: `Bearer ${token}` } });

/** The level in the shape the builders take. */
export function toOutlineChildren(level: OutlineLevel): OutlineChildren {
  const childDocs: Record<string, INode> = {};
  for (const child of level.children)
    childDocs[child.id] = child as unknown as INode;
  return { full: level.node as unknown as INode, childDocs };
}

/**
 * Reads one level of the outline from the server, which sends only what its
 * rows are built from rather than each child's whole document. Null when
 * there is no signed-in user to ask as (a public visitor): the caller reads
 * Firestore itself then. Throws when the server does not send the level.
 */
export async function fetchOutlineLevel(
  appName: string,
  nodeId: string,
): Promise<OutlineChildren | null> {
  const token = await getIdToken();
  if (!token) return null;
  const url = `/api/nodes/outline?${new URLSearchParams({ appName, nodeId })}`;
  let response = await request(url, token);
  if (response.status === 401) {
    // A cached token can be refused; ask once more with a fresh one.
    const fresh = await getIdToken(true);
    if (fresh) response = await request(url, fresh);
  }
  if (!response.ok)
    throw new Error(`Reading the outline failed (${response.status})`);
  return toOutlineChildren((await response.json()) as OutlineLevel);
}
