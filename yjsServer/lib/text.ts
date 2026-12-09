import diff from "fast-diff";
import type * as Y from "yjs";

import { UPDATE_TIME, type NodeData } from "./types";

export { UPDATE_TIME };
export { micros } from "./types";

/**
 * Where a field's text lives on its node, and how a Y.Text is changed to new
 * text: by its differences only, so the cursors of the people in it stay
 * where they are and what they type at the same time is kept.
 */

/** A field's text as stored on its node. */
export function textOf(
  node: NodeData | null,
  property: string,
  structured: boolean,
): string {
  if (!node) return "";
  if (property === "title")
    return typeof node.title === "string" ? node.title : "";
  const value = structured
    ? node.textValue && node.textValue[property]
    : node.properties && node.properties[property];
  return typeof value === "string" ? value : "";
}

/** The node a field takes its text from, or null. A title never inherits. */
export function inheritanceRef(
  node: NodeData | null,
  property: string,
): string | null {
  if (!node || property === "title") return null;
  const ref =
    node.inheritance &&
    node.inheritance[property] &&
    node.inheritance[property]!.ref;
  return typeof ref === "string" && ref ? ref : null;
}

/** Changes `yText` to read `next`, touching only what differs. */
export function setText(
  yText: Y.Text,
  next: string,
  origin: unknown,
): boolean {
  const current = yText.toString();
  if (current === next) return false;
  yText.doc!.transact(() => {
    let index = 0;
    for (const [op, chunk] of diff(current, next)) {
      if (op === diff.EQUAL) index += chunk.length;
      else if (op === diff.DELETE) yText.delete(index, chunk.length);
      else {
        yText.insert(index, chunk);
        index += chunk.length;
      }
    }
  }, origin);
  return true;
}

/**
 * Maps a position in `base` to the same place in `local`.
 *
 * `pastInsertions` decides what happens when the position sits exactly at
 * the end of the text both hold: the start of a range someone else deleted
 * must land after anything typed at that offset, or the deletion would take
 * the typing with it; the end of a range stays where it is.
 */
function positionMapper(
  base: string,
  local: string,
  pastInsertions = false,
): (pos: number) => number {
  const parts = diff(base, local);
  return (pos) => {
    let b = 0;
    let l = 0;
    for (const [op, chunk] of parts) {
      if (op === diff.EQUAL) {
        const within = pastInsertions
          ? pos < b + chunk.length
          : pos <= b + chunk.length;
        if (within) return l + (pos - b);
        b += chunk.length;
        l += chunk.length;
      } else if (op === diff.DELETE) {
        if (pos < b + chunk.length) return l;
        b += chunk.length;
      } else l += chunk.length;
    }
    return l;
  };
}

/**
 * Someone changed a field outside the editor (`base` -> `remote`) while the
 * room holds typing not yet saved (`base` -> `local`). Their change is
 * applied on top of the typing instead of replacing it; where both touched
 * the same text, theirs wins.
 */
export function mergeExternal(
  base: string,
  local: string,
  remote: string,
): string {
  if (local === base) return remote;
  if (remote === base || remote === local) return local;
  const map = positionMapper(base, local);
  const mapStart = positionMapper(base, local, true);
  const edits: Array<{ from: number; to: number; insert: string }> = [];
  let b = 0;
  for (const [op, chunk] of diff(base, remote)) {
    if (op === diff.EQUAL) b += chunk.length;
    else if (op === diff.DELETE) {
      edits.push({ from: mapStart(b), to: map(b + chunk.length), insert: "" });
      b += chunk.length;
    } else edits.push({ from: map(b), to: map(b), insert: chunk });
  }
  edits.sort((x, y) => y.from - x.from || y.to - x.to);
  let out = local;
  for (const e of edits)
    out = out.slice(0, e.from) + e.insert + out.slice(Math.max(e.from, e.to));
  return out;
}
