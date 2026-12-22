import { useCallback, useReducer, useRef } from "react";

/** How many nodes Back can go back through. */
export const BACK_HISTORY_LIMIT = 50;

type HistoryNode = { id?: string; _temporary?: boolean } | null | undefined;

export type BackHistory = {
  /** The node Back goes to, or null when there is none. */
  backTo: string | null;
  /** Goes back one node. Keeps one identity. */
  goBack: () => void;
};

/**
 * The nodes opened before the open one, for a Back button: each node the
 * page opens, however it was opened, is added to the history when the next
 * one opens, and Back opens the last one again.
 *
 * Kept by whoever calls it, so it lasts as long as that component: the node
 * page keeps it for the compass, which is rebuilt each time the page shows a
 * node it has to read first.
 *
 * Worked out while rendering, so a navigation renders once with the history
 * already updated. A skill's proposal is shown as a temporary node, which is
 * not stored and could not be opened again: it is never added.
 */
export function useBackHistory(
  node: HistoryNode,
  navigate: (nodeId: string) => void,
): BackHistory {
  const stackRef = useRef<string[]>([]);
  const lastRef = useRef<{ id: string; temporary: boolean } | null>(null);
  // The node Back is opening: when it opens, the node left is not added.
  const goingBackToRef = useRef<string | null>(null);

  const id = node?.id ?? null;
  if (id && lastRef.current?.id !== id) {
    const left = lastRef.current;
    const wentBack = goingBackToRef.current === id;
    goingBackToRef.current = null;
    if (left && !left.temporary && !wentBack) {
      const stack = stackRef.current;
      if (stack[stack.length - 1] !== left.id) stack.push(left.id);
      if (stack.length > BACK_HISTORY_LIMIT) stack.shift();
    }
    lastRef.current = { id, temporary: node?._temporary === true };
  }

  // Back renders again at once, so the button shows where it goes next even
  // when the node it went back to could not be opened.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const goBack = useCallback(() => {
    const stack = stackRef.current;
    // Not to the node open now (it can be on top after a Back that failed).
    while (
      stack.length > 0 &&
      stack[stack.length - 1] === lastRef.current?.id
    ) {
      stack.pop();
    }
    const previous = stack.pop();
    rerender();
    if (!previous) return;
    goingBackToRef.current = previous;
    navigateRef.current(previous);
  }, []);

  const stack = stackRef.current;
  return { backTo: stack[stack.length - 1] ?? null, goBack };
}
