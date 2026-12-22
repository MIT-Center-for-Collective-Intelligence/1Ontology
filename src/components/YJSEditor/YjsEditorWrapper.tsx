import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { QuillBinding } from "y-quill";
import Quill from "quill";
import QuillCursors from "quill-cursors";
import { Box, Typography } from "@mui/material";
import "quill/dist/quill.snow.css";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { getAuth, onIdTokenChanged } from "firebase/auth";
import { capitalizeFirstLetter } from "@components/lib/utils/string.utils";
import { DISPLAY, WS_URL } from "@components/lib/CONSTANTS";
import {
  CLOSE,
  ClientMessage,
  MESSAGE_APP,
  ServerMessage,
  userColor,
} from "@components/lib/collab/protocol";

Quill.register("modules/cursors", QuillCursors);

/** How long after the last change the server saves (yjsServer saveDelayMs). */
const SERVER_SAVE_DELAY_MS = 2000;
/** After this long without a first sync, say the server cannot be reached. */
const SLOW_CONNECT_MS = 6000;
/** How long before fetching an ID token is tried again. */
const TOKEN_RETRY_MS = 5000;

type Status =
  | "connecting"
  | "connected"
  | "disconnected"
  | "refused"
  | "signedOut"
  | "unreachable";

/**
 * A text field several people edit at once. The text lives in a Yjs room on
 * the collaborative editing server (yjsServer/), which checks who is
 * connecting, loads the text from Firestore, saves it back, and keeps a
 * history entry per person. Here:
 * - the connection carries the user's Firebase ID token, refreshed when it
 *   changes or when the server asks for a new one;
 * - the editor shows the stored text read-only until the room has synced,
 *   so nothing typed early is lost;
 * - other people's cursors show in their own colour, with who is editing,
 *   whether the text is saved, and whether the connection is down;
 * - leaving the field tells the server, which ends this person's editing
 *   session in the history.
 */
const YjsEditorWrapper = ({
  fullname,
  username,
  property,
  nodeId,
  structured,
  checkDuplicateTitle,
  autoFocus,
  cursorPosition,
  onEditorReady,
  setEditorContent,
  fallbackContent,
  placeholder,
}: {
  fullname: string;
  username: string;
  property: string;
  nodeId: string;
  structured: boolean;
  checkDuplicateTitle: Function;
  autoFocus: boolean;
  cursorPosition: number | null;
  onEditorReady?: (editor: Quill) => void;
  setEditorContent: any;
  fallbackContent?: string;
  placeholder?: string;
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Quill | null>(null);
  const [errorDuplicate, setErrorDuplicate] = useState(false);
  const [synced, setSynced] = useState(false);
  const [status, setStatus] = useState<Status>("connecting");
  const [readOnly, setReadOnly] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [others, setOthers] = useState<string[]>([]);
  // The latest values for the handlers set up once per field.
  const fallbackRef = useRef(fallbackContent);
  fallbackRef.current = fallbackContent;
  const checkDuplicateRef = useRef(checkDuplicateTitle);
  checkDuplicateRef.current = checkDuplicateTitle;
  const setContentRef = useRef(setEditorContent);
  setContentRef.current = setEditorContent;
  const onReadyRef = useRef(onEditorReady);
  onReadyRef.current = onEditorReady;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !property || !nodeId || !username) return;
    let disposed = false;
    setSynced(false);
    setStatus("connecting");
    setReadOnly(false);
    setSaving("idle");
    setOthers([]);
    setErrorDuplicate(false);

    const ydoc = new Y.Doc();
    const yText = ydoc.getText("quill");
    const provider = new WebsocketProvider(
      WS_URL,
      `${nodeId}-${property}`,
      ydoc,
      {
        connect: false,
        params: {
          nodeId,
          property,
          // Sent up front, so the server binds this browser's edits even if
          // its catch-up arrives before its awareness.
          clientId: String(ydoc.clientID),
          ...(structured ? { type: "structured" } : {}),
        },
      },
    );
    provider.awareness.setLocalStateField("user", {
      name: fullname,
      uname: username,
      color: userColor(username),
    });

    // A fresh element per field: a Quill instance cannot be reused.
    const host = document.createElement("div");
    container.appendChild(host);
    const editor = new Quill(host, {
      modules: {
        cursors: { hideDelayMs: 3000, transformOnTextChange: true },
        toolbar: false,
        history: { userOnly: true },
        clipboard: {
          matchVisual: false,
          matchers: [
            [
              "span[style], div[style], p[style]",
              (node: any) => ({ ops: [{ insert: node.innerText }] }),
            ],
          ],
        },
      },
      placeholder: `${
        placeholder ||
        capitalizeFirstLetter(DISPLAY[property] ? DISPLAY[property] : property)
      }...`,
      theme: "snow",
      formats: [],
    });
    editorRef.current = editor;
    // The stored text, read-only, until the room has synced.
    editor.disable();
    if (fallbackRef.current) editor.setText(fallbackRef.current);
    onReadyRef.current?.(editor);

    let binding: QuillBinding | null = null;
    let isReadOnly = false;
    let lastLocalChange = 0;

    const send = (message: ClientMessage) => {
      const ws = provider.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_APP);
      encoding.writeVarString(encoder, JSON.stringify(message));
      ws.send(encoding.toUint8Array(encoder));
    };

    provider.messageHandlers[MESSAGE_APP] = (_encoder, decoder) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(decoding.readVarString(decoder));
      } catch {
        return;
      }
      if (message.type === "hello") {
        isReadOnly = !!message.readOnly;
        setReadOnly(isReadOnly);
        if (binding) editor.enable(!isReadOnly);
      } else if (message.type === "saved") {
        // A change made after this save started is saved by the next one.
        if (Date.now() - lastLocalChange > SERVER_SAVE_DELAY_MS)
          setSaving("saved");
      }
    };

    provider.on("sync", (isSynced: boolean) => {
      if (!isSynced || binding || disposed) return;
      binding = new QuillBinding(yText, editor, provider.awareness);
      editor.enable(!isReadOnly);
      setSynced(true);
      setContentRef.current(yText.toString());
      if (property === "title")
        setErrorDuplicate(!!checkDuplicateRef.current(yText.toString()));
    });

    // A refused token is renewed once and the field reconnects with the new
    // one. If that one is refused too, the field stops: reconnecting on its
    // own would ask Google for a new token every few seconds for every open
    // field, until the project's token quota runs out.
    let renewedToken = false;
    const stopped = (s: Status) => s === "refused" || s === "signedOut";

    provider.on("status", ({ status }: { status: string }) => {
      if (status === "connected") {
        renewedToken = false;
        setStatus("connected");
      } else if (status === "disconnected")
        setStatus((s) => (stopped(s) ? s : "disconnected"));
    });

    provider.on("connection-close", (event: CloseEvent | null) => {
      const code = event?.code;
      if (code === CLOSE.UNAUTHENTICATED) {
        // Not again with the refused token: reconnect once the new one is in.
        provider.shouldConnect = false;
        if (renewedToken) {
          setStatus("signedOut");
          return;
        }
        renewedToken = true;
        getAuth()
          .currentUser?.getIdToken(true)
          .then((token) => {
            if (disposed) return;
            provider.params.token = token;
            provider.connect();
          })
          .catch(() => {
            if (!disposed) setStatus("signedOut");
          });
      } else if (
        code === CLOSE.FORBIDDEN ||
        code === CLOSE.NOT_FOUND ||
        code === CLOSE.BAD_REQUEST
      ) {
        provider.shouldConnect = false;
        setStatus("refused");
      }
    });

    // The preview, the duplicate-title check and the save state follow the
    // text, whoever changed it.
    yText.observe((event) => {
      const text = yText.toString();
      setContentRef.current(text);
      if (event.transaction.local) {
        lastLocalChange = Date.now();
        setSaving("saving");
        if (property === "title")
          setErrorDuplicate(!!checkDuplicateRef.current(text));
      }
    });

    const updateOthers = () => {
      const names = new Set<string>();
      provider.awareness.getStates().forEach((state: any, clientId: number) => {
        const user = state?.user;
        if (clientId === ydoc.clientID || !user || user.uname === username)
          return;
        names.add(user.name || user.uname);
      });
      setOthers([...names]);
    };
    provider.awareness.on("change", updateOthers);

    // Leaving the field ends this person's editing session on the server.
    const onSelection = (range: unknown, oldRange: unknown) => {
      if (range === null && oldRange !== null) send({ type: "blur" });
    };
    editor.on("selection-change", onSelection);
    const onUnload = () => send({ type: "blur" });
    window.addEventListener("beforeunload", onUnload);

    const slow = setTimeout(() => {
      if (!disposed && !binding)
        setStatus((s) => (stopped(s) ? s : "unreachable"));
    }, SLOW_CONNECT_MS);

    // Connect once the ID token is in hand, and keep it current. Fetching
    // the token can fail on its own (a cold start, a refresh), and the
    // provider cannot reconnect without one, so it is fetched again.
    const auth = getAuth();
    let connectTimer: ReturnType<typeof setTimeout> | undefined;
    const connect = () => {
      if (disposed) return;
      clearTimeout(connectTimer);
      connectTimer = undefined;
      const user = auth.currentUser;
      if (!user) {
        connectTimer = setTimeout(connect, TOKEN_RETRY_MS);
        return;
      }
      user
        .getIdToken()
        .then((token) => {
          if (disposed) return;
          provider.params.token = token;
          setStatus("connecting");
          provider.connect();
        })
        .catch(() => {
          if (disposed) return;
          setStatus("unreachable");
          connectTimer = setTimeout(connect, TOKEN_RETRY_MS);
        });
    };
    const stopTokenWatch = onIdTokenChanged(auth, (user) => {
      user
        ?.getIdToken()
        .then((token) => {
          if (disposed) return;
          provider.params.token = token;
          if (provider.wsconnected || provider.wsconnecting) return;
          // Connect with this token: connect() would only fetch it again.
          clearTimeout(connectTimer);
          connectTimer = undefined;
          setStatus("connecting");
          provider.connect();
        })
        .catch(() => {});
    });
    connect();

    return () => {
      disposed = true;
      clearTimeout(slow);
      clearTimeout(connectTimer);
      stopTokenWatch();
      send({ type: "blur" });
      window.removeEventListener("beforeunload", onUnload);
      editor.off("selection-change", onSelection);
      provider.awareness.off("change", updateOthers);
      binding?.destroy();
      provider.destroy();
      provider.awareness.destroy();
      ydoc.destroy();
      if (host.parentNode === container) container.removeChild(host);
      editorRef.current = null;
    };
  }, [fullname, username, property, nodeId, structured, placeholder]);

  useEffect(() => {
    if (!synced || !autoFocus || !editorRef.current) return;
    const timer = setTimeout(() => {
      const editor = editorRef.current;
      if (editor && cursorPosition !== null) {
        editor.focus();
        editor.setSelection(cursorPosition);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [synced, autoFocus, cursorPosition]);

  const note = (() => {
    if (status === "refused") return "This field can't be edited here.";
    if (status === "signedOut")
      return "Your sign-in has expired. Reload the page to edit this field.";
    if (!synced)
      return status === "unreachable"
        ? "Can't reach the editing server. Retrying…"
        : "Connecting…";
    if (status === "disconnected" || status === "unreachable")
      return "Offline. Your changes will be saved when the connection is back.";
    const parts: string[] = [];
    if (readOnly) parts.push("Read-only");
    if (others.length)
      parts.push(
        `${others.slice(0, 3).join(", ")}${others.length > 3 ? ` and ${others.length - 3} more` : ""} ${
          others.length === 1 ? "is" : "are"
        } editing`,
      );
    if (saving === "saving") parts.push("Saving…");
    else if (saving === "saved") parts.push("Saved");
    return parts.join(" · ");
  })();

  return (
    <>
      {property === "title" && errorDuplicate && (
        <Typography color="red" sx={{ ml: "15px" }}>
          There is already a node with this title! Please try to create a unique
          title.
        </Typography>
      )}

      <Box
        ref={containerRef}
        data-testid="collab-editor"
        sx={{
          "& .ql-container": {
            borderBottomRightRadius: "20px",
            borderBottomLeftRadius: "20px",
            minHeight: "70px",
            border: "none !important",
            fontSize:
              property === "title" ? "24px !important" : "18px !important",
          },
        }}
      />
      {note && (
        <Typography
          data-testid="collab-status"
          role="status"
          sx={{
            fontSize: "12px",
            lineHeight: 1.5,
            color: "text.secondary",
            px: "15px",
            pb: "4px",
            userSelect: "none",
          }}
        >
          {note}
        </Typography>
      )}
    </>
  );
};

export default YjsEditorWrapper;
