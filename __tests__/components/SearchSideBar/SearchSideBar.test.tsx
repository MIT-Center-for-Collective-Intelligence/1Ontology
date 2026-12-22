/**
 * @jest-environment jsdom
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Fuse from "fuse.js";
import SearchSideBar from "@components/components/SearchSideBar/SearchSideBar";
import { Post } from "@components/lib/utils/Post";

jest.mock("@components/lib/utils/Post", () => ({ Post: jest.fn() }));
jest.mock("@components/lib/firestoreClient/errors.firestore", () => ({
  getBrowser: jest.fn(),
  getOperatingSystem: jest.fn(),
}));

const post = Post as jest.Mock;
const LOADED = ["Teach", "Teach (Actor)", "Coach", "Act", "Train"].map(
  (title) => ({ id: title, title }),
);
const fuse = new Fuse(LOADED, { keys: ["title"] });

const show = () =>
  render(
    <SearchSideBar
      openSearchedNode={jest.fn()}
      searchWithFuse={(q: string) => fuse.search(q).map((r) => r.item)}
      lastSearches={[]}
      updateLastSearches={jest.fn()}
      appName="A"
      isExperimentalSearch={false}
    />,
  );
const box = () => screen.getByPlaceholderText("Search...");
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const enter = () =>
  act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
const titles = () =>
  screen.queryAllByRole("listitem").map((e) => e.textContent);

beforeEach(() => post.mockReset());

it("labels what shows while typing, and lists only real title matches", () => {
  show();
  type("teach");
  expect(screen.getByText(/^Quick matches/)).toBeTruthy();
  expect(titles()).toEqual(["Teach", "Teach (Actor)"]);
  expect(post).not.toHaveBeenCalled();
});

it("says so when there are no quick matches, and searches from the link", async () => {
  post.mockResolvedValue({ results: [{ id: "x", title: "Instruct" }] });
  show();
  type("zebra");
  expect(screen.getByText(/^No quick matches/)).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByText(/^Press Enter/)));
  expect(screen.getByText("Search results")).toBeTruthy();
  expect(titles()).toEqual(["Instruct"]);
});

it("goes back to quick matches when the user types again", async () => {
  post.mockResolvedValue({ results: [{ id: "x", title: "Instruct" }] });
  show();
  type("teach");
  await enter();
  type("train");
  expect(screen.getByText(/^Quick matches/)).toBeTruthy();
  expect(titles()).toEqual(["Train"]);
});

it("drops an answer for text that has since changed", async () => {
  let answer: any;
  post.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  show();
  type("teach");
  await enter();
  type("train");
  await act(async () => answer({ results: [{ id: "x", title: "Instruct" }] }));
  expect(titles()).toEqual(["Train"]);
});

it("says when the search failed or found nothing", async () => {
  const error = jest.spyOn(console, "error").mockImplementation(() => {});
  post.mockRejectedValue(new Error("down"));
  show();
  type("teach");
  await enter();
  expect(screen.getByText(/isn't working right now/)).toBeTruthy();
  post.mockResolvedValue({ results: [] });
  await enter();
  expect(screen.getByText(/^The search found nothing/)).toBeTruthy();
  error.mockRestore();
});
