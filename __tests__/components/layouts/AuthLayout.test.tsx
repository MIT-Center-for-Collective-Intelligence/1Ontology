/**
 * @jest-environment jsdom
 */
import { render } from "@testing-library/react";
import React from "react";
import AuthLayout from "@components/components/layouts/AuthLayout";
import { DEFAULT_APP_PATH } from "@components/lib/utils/routes";

const mockRouter: any = { isReady: true, query: {} };
let mockAuth: any;
jest.mock("next/router", () => ({ useRouter: () => mockRouter }));
jest.mock("@components/components/context/AuthContext", () => ({
  useAuth: () => [mockAuth],
}));
jest.mock("@components/components/layouts/FullPageLogoLoading", () => ({
  __esModule: true,
  default: () => null,
}));

const signedOut = {
  isAuthInitialized: true,
  isAuthenticated: false,
  emailVerified: false,
  settings: { theme: "Dark" },
};

beforeEach(() => {
  window.matchMedia = (() => ({
    matches: true,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as any;
  mockRouter.query = {};
  mockRouter.replace = jest.fn();
  mockRouter.prefetch = jest.fn().mockResolvedValue(undefined);
  mockAuth = signedOut;
});

it("downloads the app's page before signing in, then opens it directly", () => {
  const { rerender } = render(<AuthLayout>form</AuthLayout>);
  expect(mockRouter.prefetch).toHaveBeenCalledWith(DEFAULT_APP_PATH);
  expect(mockRouter.replace).not.toHaveBeenCalled();
  mockAuth = { ...signedOut, isAuthenticated: true, emailVerified: true };
  rerender(<AuthLayout>form</AuthLayout>);
  expect(mockRouter.replace).toHaveBeenCalledWith(DEFAULT_APP_PATH);
});

it("does the same for the page the user came from", () => {
  mockRouter.query = { from: "/some_ontology#node" };
  mockAuth = { ...signedOut, isAuthenticated: true, emailVerified: true };
  render(<AuthLayout>form</AuthLayout>);
  expect(mockRouter.prefetch).toHaveBeenCalledWith("/some_ontology#node");
  expect(mockRouter.replace).toHaveBeenCalledWith("/some_ontology#node");
});
