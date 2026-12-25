/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import SignInPage from "@components/pages/signin";

const mockSignIn = jest.fn();
const mockReload = jest.fn();
let mockAuth: any = { accountError: null };
jest.mock("firebase/auth", () => ({ getAuth: jest.fn(), signOut: jest.fn() }));
jest.mock("next/router", () => ({ useRouter: () => ({}) }));
jest.mock("notistack", () => ({
  useSnackbar: () => ({ closeSnackbar: jest.fn() }),
}));
jest.mock("@components/lib/firestoreClient/auth", () => ({
  signIn: (...args: any[]) => mockSignIn(...args),
}));
jest.mock("@components/components/context/AuthContext", () => ({
  useAuth: () => [
    mockAuth,
    { handleError: jest.fn(), reloadAccount: mockReload },
  ],
}));
jest.mock("@components/components/layouts/AuthLayout", () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));

it("shows and hides the typed password without signing in", () => {
  render(<SignInPage />);
  const input = screen.getByLabelText("Password") as HTMLInputElement;
  fireEvent.change(input, { target: { value: "secret" } });
  expect(input.type).toBe("password");
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(input.type).toBe("text");
  expect(input.value).toBe("secret");
  fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
  expect(input.type).toBe("password");
  expect(mockSignIn).not.toHaveBeenCalled();
});

it("stops loading and offers to try again when the account can't be read", async () => {
  mockSignIn.mockResolvedValue({ emailVerified: true });
  const { rerender } = render(<SignInPage />);
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "secret" },
  });
  await act(async () => {
    fireEvent.submit(screen.getByTestId("signin-form"));
  });
  const submit = screen.getByLabelText("submit") as HTMLButtonElement;
  expect(submit.disabled).toBe(true);

  mockAuth = { accountError: "Couldn't load it" };
  rerender(<SignInPage />);
  expect(submit.disabled).toBe(false);
  expect(screen.getByRole("alert").textContent).toContain("Couldn't load it");
  fireEvent.click(screen.getByText("Try again"));
  expect(mockReload).toHaveBeenCalledTimes(1);
});
