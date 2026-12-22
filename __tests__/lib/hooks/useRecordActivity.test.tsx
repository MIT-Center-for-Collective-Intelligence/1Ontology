/**
 * @jest-environment jsdom
 */
import { fireEvent, renderHook } from "@testing-library/react";
import { updateDoc } from "firebase/firestore";
import { useRecordActivity } from "@components/lib/hooks/useRecordActivity";

jest.mock("firebase/firestore", () => ({
  getFirestore: () => ({}),
  doc: (_db: any, ...path: string[]) => path.join("/"),
  serverTimestamp: () => "SERVER_TIME",
  updateDoc: jest.fn(() => Promise.resolve()),
}));

const writes = updateDoc as jest.Mock;
let visibility = "visible";

beforeEach(() => {
  jest.useFakeTimers();
  writes.mockClear();
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => visibility,
  });
});
afterEach(() => jest.useRealTimers());

it("records opening the app, with the server's time", () => {
  renderHook(() => useRecordActivity("ann"));
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes).toHaveBeenCalledWith("users/ann", {
    lastInteracted: "SERVER_TIME",
  });
});

it.each([
  "pointerDown",
  "pointerMove",
  "keyDown",
  "wheel",
  "touchMove",
] as const)("counts %s, at most once a minute", (event) => {
  renderHook(() => useRecordActivity("ann"));
  fireEvent[event](document.body);
  expect(writes).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(60_000);
  fireEvent[event](document.body);
  fireEvent[event](document.body);
  expect(writes).toHaveBeenCalledTimes(2);
});

it("records nothing while idle, in a hidden tab, or without a user", () => {
  const { rerender } = renderHook(({ u }) => useRecordActivity(u), {
    initialProps: { u: "ann" as string | null },
  });
  jest.advanceTimersByTime(600_000);
  expect(writes).toHaveBeenCalledTimes(1);
  visibility = "hidden";
  fireEvent.keyDown(document.body);
  expect(writes).toHaveBeenCalledTimes(1);
  visibility = "visible";
  rerender({ u: null });
  fireEvent.keyDown(document.body);
  expect(writes).toHaveBeenCalledTimes(1);
});
