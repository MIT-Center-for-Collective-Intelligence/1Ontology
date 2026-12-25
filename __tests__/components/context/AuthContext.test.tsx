/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import React from "react";
import {
  AuthProvider,
  useAuth,
} from "@components/components/context/AuthContext";
import { retrieveAuthenticatedUser } from "@components/lib/firestoreClient/auth";

let mockAnnounce: (user: any) => void;
const mockAuth: any = { currentUser: null };
jest.mock("firebase/auth", () => ({
  getAuth: () => mockAuth,
  onAuthStateChanged: (_auth: any, listener: any) => {
    mockAnnounce = listener;
    return () => {};
  },
}));
jest.mock("notistack", () => {
  const enqueueSnackbar = jest.fn();
  return { useSnackbar: () => ({ enqueueSnackbar }) };
});
jest.mock("@components/lib/firestoreClient/auth", () => ({
  retrieveAuthenticatedUser: jest.fn(),
}));

const readProfile = retrieveAuthenticatedUser as jest.Mock;
const profile = { user: { uname: "sam" }, theme: "Dark" };
const account = (over = {}) => ({
  uid: "u",
  emailVerified: true,
  getIdTokenResult: jest.fn().mockResolvedValue({ claims: {} }),
  ...over,
});
const start = () =>
  renderHook(() => useAuth(), { wrapper: AuthProvider as any }).result;
const announce = async (user: any) => {
  mockAuth.currentUser = user;
  await act(async () => mockAnnounce(user));
};
const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => {});
  readProfile.mockReset().mockResolvedValue(profile);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("tries a failed read again after a second", async () => {
  readProfile.mockRejectedValueOnce({ code: "unavailable" });
  const auth = start();
  await announce(account());
  expect(auth.current[0].isAuthInitialized).toBe(false);
  await wait(1000);
  expect(auth.current[0].isAuthenticated).toBe(true);
});

it("ends with an error instead of loading forever, and can be retried", async () => {
  readProfile.mockRejectedValue({ code: "unavailable" });
  const auth = start();
  await announce(account());
  await wait(12_000);
  expect(readProfile).toHaveBeenCalledTimes(4);
  expect(auth.current[0].isAuthInitialized).toBe(true);
  expect(auth.current[0].accountError).toContain("try again");
  readProfile.mockResolvedValue(profile);
  await act(async () => auth.current[1].reloadAccount());
  expect(auth.current[0].isAuthenticated).toBe(true);
  expect(auth.current[0].accountError).toBeNull();
});

it("says so when the account has no profile", async () => {
  readProfile.mockResolvedValue({ user: null, theme: "Dark" });
  const auth = start();
  await announce(account());
  expect(auth.current[0].accountError).toContain("no profile");
});

it("does not ask again soon when the token quota is used up", async () => {
  const user = account({
    getIdTokenResult: jest
      .fn()
      .mockRejectedValue({ code: "auth/quota-exceeded" }),
  });
  start();
  await announce(user);
  await wait(14_000);
  expect(user.getIdTokenResult).toHaveBeenCalledTimes(1);
  await wait(1_000);
  expect(user.getIdTokenResult).toHaveBeenCalledTimes(2);
});

it("does not bring back an account that signed out while it was read", async () => {
  let answer: (value: any) => void = () => {};
  readProfile.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const auth = start();
  await announce(account());
  await announce(null);
  await act(async () => answer(profile));
  expect(auth.current[0].isAuthenticated).toBe(false);
});
