/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { getDocFromServer } from "firebase/firestore";
import { fetchSingleNode } from "@components/lib/utils/ontology.helpers";
import {
  readNodeToOpen,
  useNodeToOpen,
} from "@components/lib/hooks/useNodeToOpen";

jest.mock("firebase/firestore", () => ({
  doc: (_db: any, _c: string, id: string) => id,
  getDocFromServer: jest.fn(),
}));
jest.mock("@components/lib/utils/ontology.helpers", () => ({
  fetchSingleNode: jest.fn(),
}));

const db = {} as any;
const first = fetchSingleNode as jest.Mock;
const server = getDocFromServer as jest.Mock;
const has = (data: any) => ({ id: "a", data: () => data });

beforeEach(() => {
  first.mockReset().mockResolvedValue(null);
  server.mockReset();
});

describe("reading a node", () => {
  it("finds a node that the first read missed", async () => {
    server.mockResolvedValue(has({ title: "Break", appName: "A" }));
    expect((await readNodeToOpen(db, "a", "A")).node?.title).toBe("Break");
  });

  it("tells a missing node from another ontology's", async () => {
    server.mockResolvedValue(has(undefined));
    expect(await readNodeToOpen(db, "a", "A")).toEqual({ error: "not-found" });
    server.mockResolvedValue(has({ appName: "A", deleted: true }));
    expect(await readNodeToOpen(db, "a", "A")).toEqual({ error: "not-found" });
    server.mockResolvedValue(has({ appName: "B" }));
    expect(await readNodeToOpen(db, "a", "A")).toEqual({ error: "wrong-app" });
  });

  it("tries once more, then says the read failed, not that it's missing", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    server.mockRejectedValueOnce({ code: "unavailable" });
    server.mockResolvedValueOnce(has({ title: "Break", appName: "A" }));
    expect((await readNodeToOpen(db, "a", "A")).node?.title).toBe("Break");
    server.mockRejectedValue({ code: "unavailable" });
    expect(await readNodeToOpen(db, "a", "A")).toEqual({ error: "failed" });
    error.mockRestore();
  });
});

describe("opening nodes quickly", () => {
  const slowReads = () => {
    const answer: Record<string, (node: any) => void> = {};
    first.mockImplementation(
      (_db, id: string) => new Promise((resolve) => (answer[id] = resolve)),
    );
    return answer;
  };
  const open = (app = "A") =>
    renderHook((p: { app: string }) => useNodeToOpen(db, p.app), {
      initialProps: { app },
    });

  it("drops the earlier node's late answer, found or not", async () => {
    const answer = slowReads();
    server.mockResolvedValue(has(undefined));
    const { result } = open();
    const a = result.current.read("a");
    const b = result.current.read("b");
    const c = result.current.read("c");
    await act(async () => {
      answer.c({ id: "c" });
      answer.a(null);
      answer.b({ id: "b" });
    });
    expect(await a).toBeNull();
    expect(await b).toBeNull();
    expect(await c).toEqual({ node: { id: "c" } });
  });

  it("drops it after opening a loaded node, or switching ontology", async () => {
    const answer = slowReads();
    const { result, rerender } = open();
    const a = result.current.read("a");
    result.current.supersede();
    answer.a({ id: "a" });
    expect(await a).toBeNull();
    const b = result.current.read("b");
    rerender({ app: "B" });
    answer.b({ id: "b" });
    expect(await b).toBeNull();
  });
});
