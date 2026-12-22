/**
 * @jest-environment jsdom
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import ActiveUsers from "@components/components/ActiveUsers/ActiveUsers";

jest.mock("@components/components/Chat/OptimizedAvatar", () => ({
  __esModule: true,
  default: ({ alt, online }: any) => (
    <span data-testid={alt} data-online={String(!!online)} />
  ),
}));

const MINUTE = 60_000;
const START = new Date("2026-12-22T12:00:00Z").getTime();
const at = (ms: number) => ({ toMillis: () => ms, toDate: () => new Date(ms) });
const person = (uname: string, lastInteracted: any) => ({
  uname,
  fName: uname,
  lName: "X",
  node: { id: "n1", title: "" },
  lastInteracted,
});

const show = (loading = false) =>
  render(
    <ActiveUsers
      nodes={{ n1: { title: "Grasp" } }}
      displayUserLogs={jest.fn()}
      navigateToNode={jest.fn()}
      handleExpand={jest.fn()}
      fullVersion={false}
      activeUsers={{
        ann: person("ann", at(START - 5 * MINUTE)),
        me: person("me", undefined),
      }}
      currentUser={{ uname: "me" }}
      loading={loading}
    />,
  );
const online = (name: string) =>
  screen.getAllByTestId(`${name} X`)[0].dataset.online;

beforeEach(() => jest.useFakeTimers({ now: START }));
afterEach(() => jest.useRealTimers());

it("turns someone off 10 minutes after their last activity, with no new data", () => {
  show();
  expect(online("ann")).toBe("true");
  act(() => void jest.advanceTimersByTime(4 * MINUTE));
  expect(online("ann")).toBe("true");
  act(() => void jest.advanceTimersByTime(MINUTE + 30_000));
  expect(online("ann")).toBe("false");
  expect(online("me")).toBe("true");
});

it("rechecks as soon as the tab is shown again", () => {
  show();
  jest.setSystemTime(START + 60 * MINUTE);
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  expect(online("ann")).toBe("false");
});

it("says on the hover card what the avatar shows", () => {
  show();
  fireEvent.mouseOver(document.getElementById("ann")!);
  act(() => void jest.advanceTimersByTime(1000));
  expect(screen.getByText("Active now")).toBeTruthy();
  expect(screen.getByText("Grasp")).toBeTruthy();
  act(() => void jest.advanceTimersByTime(60 * MINUTE));
  expect(screen.getByText("Away · active an hour ago")).toBeTruthy();
});

it("shows circles, and nobody, until the users are loaded", () => {
  show(true);
  expect(screen.getAllByTestId("user-skeleton")).toHaveLength(8);
  expect(screen.queryByTestId("ann X")).toBeNull();
});

it("shows only the users once they are loaded", () => {
  show();
  expect(screen.queryByTestId("user-skeleton")).toBeNull();
  expect(online("ann")).toBe("true");
});
