/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { batchGetNodesByIds } from "@components/lib/utils/loadOutlineFromPathIds";
import { useOntologyNotifications } from "@components/lib/hooks/useOntologyNotifications";

jest.mock("firebase/firestore", () => ({ getFirestore: () => ({}) }));
jest.mock("@components/lib/utils/loadOutlineFromPathIds", () => ({
  batchGetNodesByIds: jest.fn(),
}));

const APP_OF: Record<string, string> = { a1: "A", a2: "A", b1: "B" };
const lookup = batchGetNodesByIds as jest.Mock;
const about = (id: string, nodeId: string, type = "node"): any => ({
  id,
  nodeId,
  type,
});
const LIST = [
  about("1", "a1"),
  about("2", "b1"),
  about("3", "deleted"),
  about("4", "", "discussion"),
  about("5", "a1"),
];
const show = (props: any) =>
  renderHook((p: any) => useOntologyNotifications(p.list, p.app, p.on), {
    initialProps: { on: true, ...props },
  });
const ids = (r: any) => r.current.map((n: any) => n.id);
const settle = () => act(async () => {});

beforeEach(() => {
  lookup.mockReset();
  lookup.mockImplementation(async (_db, wanted: string[], app: string) =>
    Object.fromEntries(
      wanted.filter((id) => APP_OF[id] === app).map((id) => [id, { id }]),
    ),
  );
});

it("keeps this ontology's notifications and the chatroom's", async () => {
  const { result } = show({ list: LIST, app: "A" });
  await settle();
  expect(ids(result)).toEqual(["1", "4", "5"]);
});

it("follows a switch of ontology", async () => {
  const { result, rerender } = show({ list: LIST, app: "A" });
  await settle();
  rerender({ list: LIST, app: "B", on: true });
  expect(ids(result)).toEqual(["4"]);
  await settle();
  expect(ids(result)).toEqual(["2", "4"]);
});

it("drops an answer that arrives after the switch", async () => {
  const { result, rerender } = show({ list: LIST, app: "A" });
  rerender({ list: LIST, app: "B", on: true });
  await settle();
  expect(ids(result)).toEqual(["2", "4"]);
});

it("looks each node up once, and only when enabled", async () => {
  const { result, rerender } = show({ list: LIST, app: "A", on: false });
  await settle();
  expect(lookup).not.toHaveBeenCalled();
  rerender({ list: LIST, app: "A", on: true });
  await settle();
  rerender({ list: [...LIST, about("6", "a2")], app: "A", on: true });
  await settle();
  expect(lookup.mock.calls.map((c) => c[1])).toEqual([
    ["a1", "b1", "deleted"],
    ["a2"],
  ]);
  expect(ids(result)).toEqual(["1", "4", "5", "6"]);
});

it("keeps notifications whose lookup failed", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  lookup.mockRejectedValue(new Error("offline"));
  const { result } = show({ list: LIST, app: "A" });
  await settle();
  expect(result.current).toHaveLength(5);
  error.mockRestore();
});
