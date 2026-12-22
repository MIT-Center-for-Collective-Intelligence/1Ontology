import { useCallback, useEffect, useRef } from "react";
import { doc, getDocFromServer, type Firestore } from "firebase/firestore";
import { NODES } from "@components/lib/firestoreClient/collections";
import { fetchSingleNode } from "@components/lib/utils/ontology.helpers";
import { INode } from "@components/types/INode";

export type OpenNodeError = "not-found" | "wrong-app" | "failed";
export type NodeToOpen =
  | { node: INode; error?: undefined }
  | { node?: undefined; error: OpenNodeError };

const RETRY_AFTER_MS = 400;

/**
 * Reads a node to open it. fetchSingleNode answers null for a node that
 * doesn't exist and also for a read that failed, or that Firestore answered
 * from an empty cache while reconnecting. So a null is checked with the
 * server before the node is said not to exist.
 */
export async function readNodeToOpen(
  db: Firestore,
  nodeId: string,
  appName: string,
): Promise<NodeToOpen> {
  const node = await fetchSingleNode(db, nodeId, appName);
  if (node) return { node };

  for (let attempt = 0; ; attempt++) {
    try {
      const snap = await getDocFromServer(doc(db, NODES, nodeId));
      const data = snap.data();
      if (!data || data.deleted) return { error: "not-found" };
      if (data.appName !== appName) return { error: "wrong-app" };
      return { node: { id: snap.id, ...data } as INode };
    } catch (error: any) {
      if (error?.code === "permission-denied") return { error: "not-found" };
      if (attempt > 0) {
        console.error("Error reading the node to open:", error);
        return { error: "failed" };
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    }
  }
}

/**
 * Reads the nodes the user opens, where only the latest counts: `read`
 * answers null when another node was opened, or the ontology switched, while
 * it was reading. `supersede` is for opening a node that needs no reading.
 */
export function useNodeToOpen(db: Firestore, appName: string) {
  const latestRef = useRef(0);

  const supersede = useCallback(() => {
    latestRef.current += 1;
  }, []);

  useEffect(() => supersede, [appName, supersede]);

  const read = useCallback(
    async (nodeId: string): Promise<NodeToOpen | null> => {
      latestRef.current += 1;
      const request = latestRef.current;
      const result = await readNodeToOpen(db, nodeId, appName);
      return latestRef.current === request ? result : null;
    },
    [db, appName],
  );

  return { read, supersede };
}
