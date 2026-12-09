import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";

import type { AppPayload } from "./types";

/**
 * Message types on the socket. 0 to 3 are y-websocket's own. 100 carries the
 * app's small JSON messages both ways:
 * - from the browser: { type: "blur" } when someone leaves the field;
 * - from the server: { type: "hello", readOnly } on connecting, and
 *   { type: "saved", at } once the text is written to Firestore.
 */
export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_QUERY_AWARENESS = 3;
export const MESSAGE_APP = 100;

/** Close codes the browser acts on. */
export const CLOSE = {
  BAD_REQUEST: 4400,
  UNAUTHENTICATED: 4401,
  FORBIDDEN: 4403,
  NOT_FOUND: 4404,
  SERVER_ERROR: 1011,
  RESTARTING: 1012,
} as const;

export function encodeAppMessage(payload: AppPayload): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_APP);
  encoding.writeVarString(encoder, JSON.stringify(payload));
  return encoding.toUint8Array(encoder);
}

/** The JSON of an app message, or null if it is not one we can read. */
export function readAppMessage(decoder: decoding.Decoder): AppPayload | null {
  try {
    const payload = JSON.parse(decoding.readVarString(decoder));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}
