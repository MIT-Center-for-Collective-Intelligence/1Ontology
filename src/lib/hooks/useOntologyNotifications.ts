import { useEffect, useMemo, useRef, useState } from "react";
import { getFirestore } from "firebase/firestore";
import { batchGetNodesByIds } from "@components/lib/utils/loadOutlineFromPathIds";
import { INotification } from "@components/types/IChat";

const isAboutNode = (n: INotification) => n.type === "node" && !!n.nodeId;

/**
 * The notifications that can be opened in the ontology `appName`: those about
 * its nodes, and those about the chatroom, which all ontologies share.
 *
 * A notification names its node but not the node's ontology, so the nodes are
 * looked up, once each. Those of other ontologies, and deleted ones, are left
 * out. So are those still being looked up; if a lookup fails they are kept.
 */
export const useOntologyNotifications = (
  notifications: INotification[],
  appName: string,
  enabled = true,
): INotification[] => {
  const [found, setFound] = useState<{
    appName: string;
    byNode: Record<string, boolean>;
  }>({ appName, byNode: {} });
  const requestedRef = useRef<{ appName: string; ids: Set<string> }>({
    appName,
    ids: new Set(),
  });

  useEffect(() => {
    if (!enabled) return;
    if (requestedRef.current.appName !== appName) {
      requestedRef.current = { appName, ids: new Set() };
    }
    const requested = requestedRef.current.ids;
    const ids = Array.from(
      new Set(notifications.filter(isAboutNode).map((n) => n.nodeId as string)),
    ).filter((id) => !requested.has(id));
    if (!ids.length) return;
    ids.forEach((id) => requested.add(id));

    batchGetNodesByIds(getFirestore(), ids, appName)
      .then((nodes) => (id: string) => id in nodes)
      .catch((error) => {
        console.error(error);
        return () => true;
      })
      .then((isHere) => {
        // The ontology was switched meanwhile.
        if (requestedRef.current.ids !== requested) return;
        setFound((prev) => ({
          appName,
          byNode: {
            ...(prev.appName === appName ? prev.byNode : {}),
            ...Object.fromEntries(ids.map((id) => [id, isHere(id)])),
          },
        }));
      });
  }, [notifications, appName, enabled]);

  return useMemo(
    () =>
      notifications.filter(
        (n) =>
          !isAboutNode(n) ||
          (found.appName === appName && found.byNode[n.nodeId as string]),
      ),
    [notifications, found, appName],
  );
};
