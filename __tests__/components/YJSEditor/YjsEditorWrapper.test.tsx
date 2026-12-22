/**
 * @jest-environment jsdom
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import * as decoding from "lib0/decoding";

// ---- Quill: a stand-in that records what the wrapper does with it ----
const quills: any[] = [];
jest.mock("quill", () => {
  class FakeQuill {
    enabled = true;
    text = "";
    handlers: Record<string, Function[]> = {};
    constructor(
      public host: HTMLElement,
      public options: any,
    ) {
      quills.push(this);
    }
    static register = jest.fn();
    enable(on = true) {
      this.enabled = on;
    }
    disable() {
      this.enabled = false;
    }
    setText(t: string) {
      this.text = t;
    }
    focus = jest.fn();
    setSelection = jest.fn();
    on(name: string, fn: Function) {
      (this.handlers[name] = this.handlers[name] || []).push(fn);
    }
    off(name: string, fn?: Function) {
      this.handlers[name] = fn
        ? (this.handlers[name] || []).filter((h) => h !== fn)
        : [];
    }
    emit(name: string, ...args: any[]) {
      (this.handlers[name] || []).forEach((h) => h(...args));
    }
  }
  return { __esModule: true, default: FakeQuill };
});
jest.mock("quill-cursors", () => ({ __esModule: true, default: {} }));
jest.mock("quill/dist/quill.snow.css", () => ({}));

const bindings: any[] = [];
jest.mock("y-quill", () => ({
  QuillBinding: jest
    .fn()
    .mockImplementation((type: any, editor: any, awareness: any) => {
      const b = { type, editor, awareness, destroy: jest.fn() };
      bindings.push(b);
      return b;
    }),
}));

// ---- y-websocket: a provider whose events the test fires ----
const providers: any[] = [];
jest.mock("y-websocket", () => {
  class FakeAwareness {
    states = new Map<number, any>();
    local: any = {};
    handlers: Record<string, Function[]> = {};
    setLocalStateField(k: string, v: any) {
      this.local[k] = v;
    }
    getStates() {
      return this.states;
    }
    on(n: string, f: Function) {
      (this.handlers[n] = this.handlers[n] || []).push(f);
    }
    off(n: string, f: Function) {
      this.handlers[n] = (this.handlers[n] || []).filter((h) => h !== f);
    }
    emit(n: string, ...a: any[]) {
      (this.handlers[n] || []).forEach((h) => h(...a));
    }
    destroy = jest.fn();
  }
  class FakeProvider {
    handlers: Record<string, Function[]> = {};
    messageHandlers: any[] = [];
    awareness = new FakeAwareness();
    shouldConnect = false;
    sent: Uint8Array[] = [];
    ws: any = { readyState: 1, send: (m: Uint8Array) => this.sent.push(m) };
    connect = jest.fn(() => {
      this.shouldConnect = true;
    });
    destroy = jest.fn();
    constructor(
      public url: string,
      public room: string,
      public doc: any,
      public opts: any,
    ) {
      this.params = { ...(opts.params || {}) };
      providers.push(this);
    }
    params: any;
    on(n: string, f: Function) {
      (this.handlers[n] = this.handlers[n] || []).push(f);
    }
    emit(n: string, ...a: any[]) {
      (this.handlers[n] || []).forEach((h) => h(...a));
    }
  }
  return { WebsocketProvider: FakeProvider };
});

// ---- Firebase auth: a signed-in user with a token ----
const getIdToken = jest.fn(async (_force?: boolean) => "token-1");
let tokenListener: Function | null = null;
jest.mock("firebase/auth", () => ({
  getAuth: () => ({ currentUser: { getIdToken } }),
  onIdTokenChanged: (_auth: any, fn: Function) => {
    tokenListener = fn;
    return () => {
      tokenListener = null;
    };
  },
}));

jest.mock("@components/lib/CONSTANTS", () => ({
  DISPLAY: { title: "Title", description: "Description" },
  WS_URL: "wss://collab.test/ws",
}));

import YjsEditorWrapper from "@components/components/YJSEditor/YjsEditorWrapper";
import { userColor } from "@components/lib/collab/protocol";

const props = {
  fullname: "Ana A",
  username: "ana",
  property: "description",
  nodeId: "n1",
  structured: false,
  checkDuplicateTitle: jest.fn(() => false),
  autoFocus: false,
  cursorPosition: null,
  setEditorContent: jest.fn(),
  fallbackContent: "Stored text",
};

/** Encodes a server app message as the server sends it, and delivers it. */
const deliver = (provider: any, payload: object) => {
  const { encodeAppMessage } = require("../../../yjsServer/lib/protocol");
  const bytes: Uint8Array = encodeAppMessage(payload);
  const decoder = decoding.createDecoder(bytes);
  const type = decoding.readVarUint(decoder);
  act(() =>
    provider.messageHandlers[type](null, decoder, provider, true, type),
  );
};

const appMessages = (provider: any) =>
  provider.sent.map((bytes: Uint8Array) => {
    const d = decoding.createDecoder(bytes);
    return {
      type: decoding.readVarUint(d),
      body: JSON.parse(decoding.readVarString(d)),
    };
  });

beforeEach(() => {
  quills.length = 0;
  bindings.length = 0;
  providers.length = 0;
  getIdToken.mockClear();
  props.setEditorContent.mockClear();
});

test("connects with the user's token, and only then", async () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  expect(provider.room).toBe("n1-description");
  expect(provider.opts.connect).toBe(false);
  expect(provider.params).toMatchObject({
    nodeId: "n1",
    property: "description",
  });
  await waitFor(() => expect(provider.connect).toHaveBeenCalled());
  expect(provider.params.token).toBe("token-1");
  expect(provider.awareness.local.user).toEqual({
    name: "Ana A",
    uname: "ana",
    color: userColor("ana"),
  });
});

test("shows the stored text read-only until the room has synced", async () => {
  render(<YjsEditorWrapper {...props} />);
  const quill = quills[0];
  const provider = providers[0];
  expect(quill.text).toBe("Stored text");
  expect(quill.enabled).toBe(false);
  expect(screen.getByTestId("collab-status")).toHaveTextContent("Connecting…");
  expect(bindings).toHaveLength(0);

  act(() => provider.emit("sync", true));
  expect(bindings).toHaveLength(1);
  expect(quill.enabled).toBe(true);
});

test("a read-only room stays read-only after syncing", async () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  deliver(provider, { type: "hello", readOnly: true });
  act(() => provider.emit("sync", true));
  expect(quills[0].enabled).toBe(false);
  expect(screen.getByTestId("collab-status")).toHaveTextContent("Read-only");
});

test("asks for a fresh token when the server wants one, and stops when refused", async () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  await waitFor(() => expect(provider.connect).toHaveBeenCalled());
  getIdToken.mockResolvedValueOnce("token-2");
  act(() => provider.emit("connection-close", { code: 4401 }));
  await waitFor(() => expect(provider.params.token).toBe("token-2"));
  expect(getIdToken).toHaveBeenLastCalledWith(true);

  act(() => provider.emit("connection-close", { code: 4403 }));
  expect(provider.shouldConnect).toBe(false);
  expect(screen.getByTestId("collab-status")).toHaveTextContent(
    "This field can't be edited here.",
  );
});

test("renews a refused token once, then stops instead of asking again and again", async () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  await waitFor(() => expect(provider.connect).toHaveBeenCalled());
  getIdToken.mockResolvedValueOnce("token-2");
  act(() => provider.emit("connection-close", { code: 4401 }));
  await waitFor(() => expect(provider.params.token).toBe("token-2"));
  // it reconnects with the new token, not the refused one
  expect(provider.connect).toHaveBeenCalledTimes(2);
  const forced = () => getIdToken.mock.calls.filter(([f]) => f === true);
  expect(forced()).toHaveLength(1);

  act(() => provider.emit("connection-close", { code: 4401 }));
  expect(provider.shouldConnect).toBe(false);
  expect(forced()).toHaveLength(1);
  expect(screen.getByTestId("collab-status")).toHaveTextContent(
    "Your sign-in has expired",
  );
});

test("a new token from Firebase is used for the next connection", async () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  await act(async () => {
    tokenListener?.({ getIdToken: async () => "token-3" });
  });
  await waitFor(() => expect(provider.params.token).toBe("token-3"));
});

test("leaving the field tells the server", () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  act(() => provider.emit("sync", true));
  quills[0].emit("selection-change", null, { index: 0, length: 0 });
  expect(appMessages(provider)).toEqual([
    { type: 100, body: { type: "blur" } },
  ]);
});

test("says who else is editing, and whether the text is saved", () => {
  render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  act(() => provider.emit("sync", true));
  provider.awareness.states.set(7, { user: { name: "Bo B", uname: "bo" } });
  provider.awareness.states.set(8, { user: { name: "Ana A", uname: "ana" } });
  act(() => provider.awareness.emit("change"));
  expect(screen.getByTestId("collab-status")).toHaveTextContent(
    "Bo B is editing",
  );

  // A local change: saving, until the server says it saved.
  act(() => provider.doc.getText("quill").insert(0, "x"));
  expect(screen.getByTestId("collab-status")).toHaveTextContent("Saving…");
  expect(props.setEditorContent).toHaveBeenLastCalledWith("x");
  jest.spyOn(Date, "now").mockReturnValue(Date.now() + 5000);
  deliver(provider, { type: "saved", at: Date.now() });
  expect(screen.getByTestId("collab-status")).toHaveTextContent("Saved");
  (Date.now as jest.Mock).mockRestore();
});

test("everything is let go when the field closes", () => {
  const { unmount } = render(<YjsEditorWrapper {...props} />);
  const provider = providers[0];
  act(() => provider.emit("sync", true));
  unmount();
  expect(bindings[0].destroy).toHaveBeenCalled();
  expect(provider.destroy).toHaveBeenCalled();
  expect(provider.awareness.destroy).toHaveBeenCalled();
});

test("a cursor colour is the same for the same person", () => {
  expect(userColor("ana")).toBe(userColor("ana"));
  expect(userColor("ana")).toMatch(/^#[0-9a-f]{6}$/);
});
