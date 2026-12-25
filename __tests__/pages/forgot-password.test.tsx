/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { sendPasswordResetEmail } from "firebase/auth";
import React from "react";
import ForgotPage from "@components/pages/forgot-password";

const mockHandleError = jest.fn();
jest.mock("firebase/auth", () => ({
  getAuth: () => ({}),
  sendPasswordResetEmail: jest.fn(),
}));
jest.mock("@components/components/context/AuthContext", () => ({
  useAuth: () => [{}, { handleError: mockHandleError }],
}));
jest.mock("@components/components/layouts/AuthLayout", () => ({
  __esModule: true,
  default: ({ children }: any) => children,
}));

const send = sendPasswordResetEmail as jest.Mock;

const sendTo = async (email: string) => {
  render(<ForgotPage />);
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: email },
  });
  await act(async () => {
    fireEvent.submit(screen.getByTestId("signin-form"));
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  mockHandleError.mockReset();
  send.mockReset().mockResolvedValue(undefined);
});
afterEach(() => jest.useRealTimers());

it("replaces the form with the address the email went to", async () => {
  await sendTo("a@b.com");
  expect(screen.getByRole("alert").textContent).toContain("a@b.com");
  expect(screen.queryByLabelText("Email")).toBeNull();
  expect(screen.queryByText("Send Email")).toBeNull();
  expect(screen.getByText("Back to sign in").getAttribute("href")).toBeTruthy();
});

it("brings the form back with the address to change it", async () => {
  await sendTo("a@b.com");
  fireEvent.click(screen.getByText("Change it"));
  const input = screen.getByLabelText("Email") as HTMLInputElement;
  expect(input.value).toBe("a@b.com");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("resends to the same address after a wait", async () => {
  await sendTo("a@b.com");
  const resend = screen.getByText("resend in 30s") as HTMLButtonElement;
  expect(resend.disabled).toBe(true);
  for (let i = 0; i < 30; i++) act(() => jest.advanceTimersByTime(1000));
  await act(async () => {
    fireEvent.click(screen.getByText("resend it"));
  });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith({}, "a@b.com");
  expect(screen.getByText("resend in 30s")).toBeTruthy();
});

it("keeps the form when sending fails or the address is empty", async () => {
  send.mockRejectedValue({ code: "auth/user-not-found" });
  await sendTo("a@b.com");
  expect(mockHandleError).toHaveBeenCalled();
  expect(screen.getByLabelText("Email")).toBeTruthy();
  send.mockClear();
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "" } });
  await act(async () => {
    fireEvent.submit(screen.getByTestId("signin-form"));
  });
  expect(send).not.toHaveBeenCalled();
});
