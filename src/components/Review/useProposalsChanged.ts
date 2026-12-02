import { useEffect, useRef } from "react";
import {
  collection,
  getFirestore,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { PROPOSALS } from "@components/lib/firestoreClient/collections";

/** How long a burst of writes is waited out before `onChange` is called. */
export const PROPOSALS_SETTLE_MS = 600;
/** How often the proposals are read again when they cannot be listened to. */
export const PROPOSALS_POLL_MS = 30_000;

/**
 * Calls `onChange` when the app's proposals change in the store: one is
 * added by the generator, or decided by this reviewer or another. A burst
 * of writes, such as a generator run, is one call. The first snapshot calls
 * it too, for whatever was written while the caller's first read was on its
 * way. Where the store refuses the listener, the proposals are read again
 * every half minute instead.
 */
export function useProposalsChanged(appName: string, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!appName) return;
    let settle: ReturnType<typeof setTimeout> | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let unsubscribe = () => {};
    const changed = () => {
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => latest.current(), PROPOSALS_SETTLE_MS);
    };
    const pollInstead = (e: unknown) => {
      console.error("proposals listener", e);
      if (!poll) poll = setInterval(() => latest.current(), PROPOSALS_POLL_MS);
    };
    try {
      unsubscribe = onSnapshot(
        query(
          collection(getFirestore(), PROPOSALS),
          where("appName", "==", appName),
          where("kind", "==", "algorithm"),
        ),
        changed,
        pollInstead,
      );
    } catch (e) {
      pollInstead(e);
    }
    return () => {
      unsubscribe();
      if (settle) clearTimeout(settle);
      if (poll) clearInterval(poll);
    };
  }, [appName]);
}
