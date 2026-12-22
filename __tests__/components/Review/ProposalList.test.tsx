/**
 * @jest-environment jsdom
 */
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";

import ProposalList from "../../../src/components/Review/ProposalList";
import { Post } from "../../../src/lib/utils/Post";

jest.mock("../../../src/lib/utils/Post", () => ({ Post: jest.fn() }));
jest.mock("firebase/firestore", () => ({
  ...jest.requireActual("firebase/firestore"),
  getFirestore: () => ({}),
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  onSnapshot: () => () => {},
}));
jest.mock("../../../src/components/SearchBox/SearchBox", () => ({
  SearchBox: () => null,
}));

const post = Post as jest.Mock;
const APP = "final-hierarchy-and-development-copy";

const row = (
  id: string,
  title: string,
  skillType?: string,
) => ({
  id,
  title,
  proposals: 1,
  pending: 1,
  ...(skillType ? { skillType } : {}),
});

const targets = (rows: any[]) =>
  post.mockImplementation(async (_url: string, body: any) => {
    if (body.action === "targets") return { nodes: rows.map((r) => ({ ...r })) };
    throw new Error(`unexpected ${body.action}`);
  });

const rows = [
  row("payroll", "(AI skill) Payroll Prep", "Project Management"),
  row("nda", "(AI skill) Triage NDA", "Real Estate & Legal"),
  row("reply", "(AI skill) Draft a Reply", "Sales & Marketing"),
  row("grant", "(AI skill) Write a Grant", "Sales & Marketing"),
  row("misc", "(AI skill) Untyped Skill"),
];

describe("the sidebar's list by skill type", () => {
  it("groups the rows under their type, with untyped rows under Other", async () => {
    targets(rows);
    render(<ProposalList appName={APP} onOpen={() => {}} dark={false} />);
    const list = screen.getByTestId("proposal-list");
    expect(await within(list).findByText("(AI skill) Payroll Prep")).toBeInTheDocument();
    expect(within(list).getByRole("heading", { name: "Project Management" })).toBeInTheDocument();
    expect(within(list).getByRole("heading", { name: "Real Estate & Legal" })).toBeInTheDocument();
    expect(within(list).getByRole("heading", { name: "Sales & Marketing" })).toBeInTheDocument();
    expect(within(list).getByRole("heading", { name: "Other" })).toBeInTheDocument();
    const sales = within(list).getByTestId("proposal-group-Sales & Marketing");
    expect(within(sales).getByText("(AI skill) Draft a Reply")).toBeInTheDocument();
    expect(within(sales).getByText("(AI skill) Write a Grant")).toBeInTheDocument();
    const other = within(list).getByTestId("proposal-group-Other");
    expect(within(other).getByText("(AI skill) Untyped Skill")).toBeInTheDocument();
  });

  it("shows only the picked type's rows, and all types again when All types is picked", async () => {
    targets(rows);
    render(<ProposalList appName={APP} onOpen={() => {}} dark={false} />);
    const list = screen.getByTestId("proposal-list");
    await within(list).findByText("(AI skill) Payroll Prep");

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Skill type" }));
    expect(screen.getByRole("option", { name: "All types" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "Sales & Marketing" }));

    expect(within(list).getByText("(AI skill) Draft a Reply")).toBeInTheDocument();
    expect(within(list).getByText("(AI skill) Write a Grant")).toBeInTheDocument();
    expect(within(list).queryByText("(AI skill) Payroll Prep")).not.toBeInTheDocument();
    expect(within(list).queryByText("(AI skill) Triage NDA")).not.toBeInTheDocument();
    expect(within(list).queryByText("(AI skill) Untyped Skill")).not.toBeInTheDocument();
    expect(within(list).queryByTestId("proposal-group-Other")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Skill type" }));
    fireEvent.click(screen.getByRole("option", { name: "Other" }));
    expect(within(list).getByText("(AI skill) Untyped Skill")).toBeInTheDocument();
    expect(within(list).queryByText("(AI skill) Draft a Reply")).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("combobox", { name: "Skill type" }));
    fireEvent.click(screen.getByRole("option", { name: "All types" }));
    expect(within(list).getByText("(AI skill) Payroll Prep")).toBeInTheDocument();
    expect(within(list).getByText("(AI skill) Triage NDA")).toBeInTheDocument();
    expect(within(list).getByText("(AI skill) Draft a Reply")).toBeInTheDocument();
    expect(within(list).getByText("(AI skill) Untyped Skill")).toBeInTheDocument();
  });
});
