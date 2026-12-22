import { useEffect, useRef } from "react";
import {
  doc,
  getFirestore,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { USERS } from "@components/lib/firestoreClient/collections";

/** Every write is read by everyone who has the app open, so at most one a
 * minute per person. */
const WRITE_EVERY_MS = 60_000;

// "wheel" and "touchmove" rather than "scroll", which also fires when the page
// scrolls by itself.
const ACTIVITY_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchmove",
] as const;

/**
 * Records on the user's document when they last used the app: on opening it,
 * then as they click, type, scroll or move the pointer in a visible tab.
 * Records nothing without a `uname`.
 */
export const useRecordActivity = (uname: string | null | undefined) => {
  const lastWriteRef = useRef<{ uname: string; at: number } | null>(null);

  useEffect(() => {
    if (!uname) return;
    const db = getFirestore();

    const record = () => {
      if (document.visibilityState !== "visible") return;
      const at = Date.now();
      const last = lastWriteRef.current;
      if (last?.uname === uname && at - last.at < WRITE_EVERY_MS) return;
      lastWriteRef.current = { uname, at };
      // The server's clock: a computer whose clock is ahead would otherwise
      // keep its user online after they leave.
      updateDoc(doc(db, USERS, uname), {
        lastInteracted: serverTimestamp(),
      }).catch((error) => console.error(error));
    };

    record();
    // In the capture phase, so a handler that stops the event doesn't hide it.
    const options = { capture: true, passive: true };
    ACTIVITY_EVENTS.forEach((name) =>
      window.addEventListener(name, record, options),
    );
    return () => {
      ACTIVITY_EVENTS.forEach((name) =>
        window.removeEventListener(name, record, options),
      );
    };
  }, [uname]);
};
