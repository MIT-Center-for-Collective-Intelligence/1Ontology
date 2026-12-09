/**
 * What the browser and the collaborative editing server (yjsServer/) say to
 * each other besides Yjs's own messages. Mirrors yjsServer/lib/protocol.js;
 * a test checks the two match.
 */

/** Small JSON messages, both ways. */
export const MESSAGE_APP = 100;

/** Why the server closed a connection. */
export const CLOSE = {
  BAD_REQUEST: 4400,
  /** The ID token is missing, expired or not valid: get a fresh one. */
  UNAUTHENTICATED: 4401,
  /** This account may not open the node. */
  FORBIDDEN: 4403,
  NOT_FOUND: 4404,
  SERVER_ERROR: 1011,
  /** The server is restarting: reconnect. */
  RESTARTING: 1012,
} as const;

/** From the server. */
export type ServerMessage =
  | { type: "hello"; readOnly: boolean }
  | { type: "saved"; at: number };

/** From the browser. */
export type ClientMessage = { type: "blur" };

/** One colour per person, the same on every visit and in every field. */
const CURSOR_COLORS = [
  "#d1495b",
  "#00798c",
  "#edae49",
  "#30638e",
  "#6a4c93",
  "#2a9d8f",
  "#e76f51",
  "#1982c4",
  "#8ac926",
  "#ff595e",
  "#3d5a80",
  "#b5179e",
];

export const userColor = (uname: string): string => {
  let hash = 0;
  for (let i = 0; i < uname.length; i++)
    hash = (hash * 31 + uname.charCodeAt(i)) | 0;
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
};
