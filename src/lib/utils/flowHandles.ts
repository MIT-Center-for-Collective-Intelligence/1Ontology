/**
 * Where a React Flow handle is, given to React Flow with the node.
 *
 * React Flow draws an edge only once both of its nodes have handle bounds,
 * which it otherwise takes from the DOM after a ResizeObserver reports the
 * node. Without them an edge is missing: to a node it has not rendered (off
 * screen, with onlyRenderVisibleElements), and after any update that gives it
 * new node objects, until each node is measured again (a measurement that can
 * be lost). Giving the handles, and the node's size, with each node draws the
 * edges without waiting on the DOM.
 */
import { Position, type Node } from "@xyflow/react";

export type FlowHandle = NonNullable<Node["handles"]>[number];

/** The handles' size, in the DOM too (FLOW_HANDLE_STYLE, or CSS that matches
 * it): React Flow's own CSS gives a handle a 5px minimum. */
export const FLOW_HANDLE_SIZE = 1;

/**
 * A handle where React Flow's CSS puts one: centered on the middle of a side
 * of the element it is positioned in. That is the node itself, of size w × h,
 * unless the node's content is `position: relative` and has a border: then it
 * is that element's padding box, `inset` (the border's width) inside.
 */
export function handleAt(
  w: number,
  h: number,
  position: Position,
  type: "source" | "target",
  id?: string | null,
  inset = 0,
): FlowHandle {
  const half = FLOW_HANDLE_SIZE / 2;
  const x =
    position === Position.Left
      ? inset - half
      : position === Position.Right
        ? w - inset - half
        : w / 2 - half;
  const y =
    position === Position.Top
      ? inset - half
      : position === Position.Bottom
        ? h - inset - half
        : h / 2 - half;
  return {
    id: id ?? null,
    type,
    position,
    x,
    y,
    width: FLOW_HANDLE_SIZE,
    height: FLOW_HANDLE_SIZE,
  };
}
