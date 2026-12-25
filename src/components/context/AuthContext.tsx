/* 
# AuthContext.tsx

`AuthContext.tsx` is a TypeScript file that serves as a critical component in managing authentication state within a React application. The file contains the implementation of an `AuthProvider` component, along with associated hooks (`useAuthState`, `useAuthDispatch`, and `useAuth`) to facilitate state management and interaction with Firebase authentication services.

## Components and Hooks

### AuthProvider Component

The `AuthProvider` component is a Functional Component (FC) that takes in children and an optional `store` prop, providing a context for managing authentication state throughout the application. It initializes a context for the authentication state (`AuthStateContext`) and authentication actions (`AuthDispatchContext`). The component utilizes the `useReducer` hook to manage state transitions based on dispatched actions.

#### Props:

- `children`: ReactNode - Child components within the AuthProvider.
- `store`: AuthState - Optional initial state for the authentication context.

#### Error Handling

The component defines a `handleError` function using the `useCallback` hook, allowing for consistent error handling. It displays error messages using the `notistack` library and has the capability to report errors to Google Cloud (TODO).

#### User Loading

The `loadAccount` function reads the signed-in user's token and profile and updates the state. It tries again when a read fails, and in the end sets `accountError`, which the sign-in page shows. `reloadAccount` runs it again.

### useEffect

The `useEffect` hook within `AuthProvider` sets up listeners for authentication state changes using Firebase's `onAuthStateChanged`. It performs actions based on whether a user is authenticated or not, including loading user details and updating the state accordingly.

### useContext Hooks

The file provides three custom hooks for interacting with the authentication context:

- `useAuthState`: Retrieves the current authentication state.
- `useAuthDispatch`: Retrieves the authentication dispatch actions.
- `useAuth`: Combines `useAuthState` and `useAuthDispatch` for a convenient tuple result.

## Usage

To use the authentication context in a component, wrap it with the `AuthProvider`:


import { AuthProvider } from './path/to/AppHeader';
*/

import { getAuth, onAuthStateChanged, User } from "firebase/auth";
import { useSnackbar } from "notistack";
import {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
} from "react";

import { retrieveAuthenticatedUser } from "@components/lib/firestoreClient/auth";
import authReducer, { INITIAL_STATE } from "@components/lib/reducers/auth";
import { AuthActions, AuthState, ErrorOptions } from "@components/types/IAuth";
import { development } from "@components/lib/CONSTANTS";

const RETRY_WAITS_MS = [1_000, 3_000, 8_000];
const QUOTA_WAITS_MS = [15_000, 30_000, 45_000];

const LOAD_FAILED =
  "We couldn’t load your account. Check your connection and try again.";
const NO_PROFILE =
  "This account has no profile on the platform. Please contact an administrator.";

const AuthStateContext = createContext<AuthState | undefined>(undefined);
const AuthDispatchContext = createContext<AuthActions | undefined>(undefined);

type Props = {
  children: ReactNode;
  store?: AuthState;
};

const AuthProvider: FC<Props> = ({ children, store }) => {
  const [state, dispatch] = useReducer(authReducer, store || INITIAL_STATE);
  const { enqueueSnackbar } = useSnackbar();

  const handleError = useCallback(
    ({ error, errorMessage, showErrorToast = true }: ErrorOptions) => {
      //TODO: setup error reporting in google cloud
      if (showErrorToast) {
        const errorString = typeof error === "string" ? error : "";
        console.error(errorString);
        if (development) {
          /*     enqueueSnackbar(
            errorMessage && errorMessage.length > 0
              ? errorMessage
              : errorString,
            {
              variant: "error",
              autoHideDuration: 10000,
            },
          ); */
        }
      }
    },
    [enqueueSnackbar],
  );

  const latestLoadRef = useRef(0);

  const loadAccount = useCallback(
    async (user: User) => {
      latestLoadRef.current += 1;
      const load = latestLoadRef.current;
      const isStale = () => latestLoadRef.current !== load;
      dispatch({ type: "accountLoading" });

      for (let attempt = 0; ; attempt++) {
        try {
          // The cached token: Firebase renews it itself before it expires, and
          // a sign-in already issues a new one. Forcing a refresh on every
          // page load counts against the project's token quota.
          const { claims } = await user.getIdTokenResult();
          if (isStale()) return;
          // The shared public-link session is read-only guest access, never a real user.
          if (claims?.publicViewer) {
            dispatch({ type: "logoutSuccess" });
            return;
          }
          const { user: profile, theme } = await retrieveAuthenticatedUser(
            user.uid,
            claims as any,
          );
          if (isStale()) return;
          if (!profile) {
            handleError({ error: "Can't find user" });
            dispatch({ type: "accountFailed", payload: NO_PROFILE });
            return;
          }
          dispatch({
            type: "loginSuccess",
            payload: {
              user: profile,
              theme,
              emailVerified: user.emailVerified,
            },
          });
          return;
        } catch (error: any) {
          if (isStale()) return;
          const waits =
            error?.code === "auth/quota-exceeded"
              ? QUOTA_WAITS_MS
              : RETRY_WAITS_MS;
          if (attempt >= waits.length) {
            console.error("Error loading the account:", error);
            dispatch({ type: "accountFailed", payload: LOAD_FAILED });
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
          if (isStale()) return;
        }
      }
    },
    [handleError],
  );

  const reloadAccount = useCallback(() => {
    const user = getAuth().currentUser;
    if (user) void loadAccount(user);
    else dispatch({ type: "logoutSuccess" });
  }, [loadAccount]);

  useEffect(() => {
    const unsubscriber = onAuthStateChanged(getAuth(), (user) => {
      dispatch({ type: "setIsLoading", payload: false });
      if (user) {
        void loadAccount(user);
      } else {
        latestLoadRef.current += 1;
        dispatch({ type: "logoutSuccess" });
      }
    });
    return () => {
      latestLoadRef.current += 1;
      unsubscriber();
    };
  }, [loadAccount]);

  const dispatchActions = { dispatch, handleError, reloadAccount };

  return (
    <AuthStateContext.Provider value={state}>
      <AuthDispatchContext.Provider value={dispatchActions}>
        {children}
      </AuthDispatchContext.Provider>
    </AuthStateContext.Provider>
  );
};

function useAuthState() {
  const context = useContext(AuthStateContext);
  if (context === undefined) {
    throw new Error("AuthStateContext must be used within a AuthProvider");
  }
  return context;
}

function useAuthDispatch() {
  const context = useContext(AuthDispatchContext);
  if (context === undefined) {
    throw new Error("AuthDispatch must be used with a AuthProvider");
  }
  return context;
}

function useAuth() {
  const res: [AuthState, AuthActions] = [useAuthState(), useAuthDispatch()];
  return res;
}

export { AuthProvider, useAuth };
