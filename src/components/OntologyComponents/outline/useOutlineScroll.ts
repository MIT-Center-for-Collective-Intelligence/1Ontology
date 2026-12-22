import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import {
  easeOutCubic,
  offsetForMode,
  resolveScrollMode,
  revealChildrenOffset,
  type RowAlign,
} from "@components/lib/outline/scroll";
import { GLIDE_MS, REVEAL_WINDOW_MS } from "./constants";
import { prefersReducedMotion, selectWithoutScroll } from "./rows";
import type { OutlineRowData, OutlineTree } from "./types";

/**
 * The outline scrolls by itself in three cases: to the node the page opens,
 * to a pulsed row, and down to show the children of a row the user opens.
 * Each scroll glides; anything the user does with the pointer, wheel or keys
 * stops it (yieldToUser).
 */
export function useOutlineScroll(
  treeRef: MutableRefObject<unknown>,
  treeData: OutlineRowData[],
) {
  const getTree = useCallback(
    () => treeRef.current as OutlineTree | null | undefined,
    [treeRef],
  );
  const glideFrameRef = useRef<number | null>(null);
  const scrollTokenRef = useRef(0);
  const pendingRevealRef = useRef<{ treeId: string; until: number } | null>(
    null,
  );

  const stopGlide = useCallback(() => {
    if (glideFrameRef.current !== null) {
      cancelAnimationFrame(glideFrameRef.current);
    }
    glideFrameRef.current = null;
  }, []);

  /** The user scrolled, clicked or pressed a key: what they do wins over a
   * scroll the outline started. */
  const yieldToUser = useCallback(() => {
    stopGlide();
    scrollTokenRef.current += 1;
    pendingRevealRef.current = null;
  }, [stopGlide]);

  /** Scrolls the list to `target()`, read again on each frame, so a row that
   * moves while rows open above it is still where the scroll ends. */
  const glideTo = useCallback(
    (el: HTMLElement, target: () => number | null) => {
      stopGlide();
      const clamp = (v: number) =>
        Math.max(0, Math.min(el.scrollHeight - el.clientHeight, v));
      const first = target();
      if (first === null) return;
      const goal = clamp(first);
      const distance = goal - el.scrollTop;
      if (Math.abs(distance) < 1) return;
      if (prefersReducedMotion()) {
        el.scrollTop = goal;
        return;
      }
      // A long way is jumped but for its last screen: the rows passed on the
      // way are not worth watching.
      let from = el.scrollTop;
      if (Math.abs(distance) > el.clientHeight * 2) {
        from = goal - Math.sign(distance) * el.clientHeight;
        el.scrollTop = from;
      }
      const startedAt = performance.now();
      const frame = (now: number) => {
        const to = target();
        if (to === null) {
          glideFrameRef.current = null;
          return;
        }
        const p = Math.min(1, (now - startedAt) / GLIDE_MS);
        el.scrollTop = from + (clamp(to) - from) * easeOutCubic(p);
        glideFrameRef.current = p < 1 ? requestAnimationFrame(frame) : null;
      };
      glideFrameRef.current = requestAnimationFrame(frame);
    },
    [stopGlide],
  );

  /** Glides a row into view. It waits two frames first, so rows opened
   * above it in the same step have reached the list. */
  const scrollRowIntoView = useCallback(
    (treeId: string, align: RowAlign) => {
      const token = ++scrollTokenRef.current;
      let tries = 0;
      const begin = () => {
        if (token !== scrollTokenRef.current) return;
        const tree = getTree();
        const el = tree?.listEl.current;
        if (!tree || !el) return;
        const index = tree.idToIndex[treeId];
        if (index === undefined) {
          if (++tries < 40) requestAnimationFrame(begin);
          return;
        }
        const rowHeight = tree.rowHeight;
        const padding = tree.props.paddingTop ?? 0;
        const mode = resolveScrollMode(
          padding + index * rowHeight,
          rowHeight,
          { top: el.scrollTop, height: el.clientHeight },
          align,
        );
        if (mode === "none") return;
        glideTo(el, () => {
          const i = tree.idToIndex[treeId];
          return i === undefined
            ? null
            : offsetForMode(
                mode,
                padding + i * rowHeight,
                rowHeight,
                el.clientHeight,
              );
        });
      };
      requestAnimationFrame(() => requestAnimationFrame(begin));
    },
    [getTree, glideTo],
  );

  /** Selects a row, as a click would, and glides it into view. */
  const selectRow = useCallback(
    (treeId: string, align: RowAlign) => {
      const tree = getTree();
      if (!tree) return;
      selectWithoutScroll(tree, treeId);
      scrollRowIntoView(treeId, align);
    },
    [getTree, scrollRowIntoView],
  );

  /** Scrolls down to show the children of the row asked for by
   * requestReveal, as far as they fit without the row leaving the top. */
  const runReveal = useCallback(() => {
    const pending = pendingRevealRef.current;
    if (!pending) return;
    if (performance.now() > pending.until) {
      pendingRevealRef.current = null;
      return;
    }
    const tree = getTree();
    const el = tree?.listEl.current;
    if (!tree || !el) return;
    const index = tree.idToIndex[pending.treeId];
    if (index === undefined) return;
    const parent = tree.visibleNodes[index];
    if (!parent?.isOpen) return;
    let end = index + 1;
    while (
      end < tree.visibleNodes.length &&
      tree.visibleNodes[end].level > parent.level
    ) {
      end += 1;
    }
    if (end === index + 1) return;
    const rowHeight = tree.rowHeight;
    const padding = tree.props.paddingTop ?? 0;
    const view = { top: el.scrollTop, height: el.clientHeight };
    const target = revealChildrenOffset(
      padding + index * rowHeight,
      padding + end * rowHeight,
      rowHeight,
      view,
    );
    if (target > view.top + 1) glideTo(el, () => target);
  }, [getTree, glideTo]);

  /** Shows a just-opened row's children: now, and again as they load. */
  const requestReveal = useCallback(
    (treeId: string) => {
      pendingRevealRef.current = {
        treeId,
        until: performance.now() + REVEAL_WINDOW_MS,
      };
      requestAnimationFrame(() => requestAnimationFrame(runReveal));
    },
    [runReveal],
  );

  // Children that arrive later (a lazy read) are revealed when they land.
  useEffect(() => {
    if (!pendingRevealRef.current) return;
    requestAnimationFrame(() => requestAnimationFrame(runReveal));
  }, [treeData, runReveal]);

  useEffect(() => stopGlide, [stopGlide]);

  return { yieldToUser, scrollRowIntoView, selectRow, requestReveal };
}
