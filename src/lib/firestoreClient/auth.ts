// Importing necessary modules and functions
import { User, UserTheme } from "@components/types/IAuth";
import {
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import {
  collection,
  getDocsFromServer,
  getFirestore,
  limit,
  query,
  where,
} from "firebase/firestore";
import { USERS } from "./collections";

// Function to sign up a new user with email and password
export const signUp = async (name: string, email: string, password: string) => {
  const newUser = await createUserWithEmailAndPassword(
    getAuth(),
    email,
    password,
  );
  // Updating the profile with the user's name
  await updateProfile(newUser.user, { displayName: name });
};

// Function to sign in a user with email and password
export const signIn = async (email: string, password: string) => {
  const userCredential = await signInWithEmailAndPassword(
    getAuth(),
    email,
    password,
  );
  // Returning the signed in user
  return userCredential.user;
};

// Function to send a verification email to the user
export const sendVerificationEmail = async () => {
  const auth = getAuth();
  if (auth.currentUser) {
    await sendEmailVerification(auth.currentUser);
  }
};

// Function to create a new id token for the current user on firebase auth database
// This token is added as authorization for every request to the server
// This validates if the user is a valid user
// export const idToken = async () => {
//   const userToken = await getAuth().currentUser?.getIdToken(
//     /* forceRefresh */ true
//   );
//   axios.defaults.headers.common["authorization"] = userToken || "";
// };

// Function to reset the password of a user
export const resetPassword = async (email: string) => {
  await sendPasswordResetEmail(getAuth(), email);
};

// Function to log out a user
export const logout = async () => {
  await signOut(getAuth());
};

/** At most one forced token refresh per this long, across the whole page. */
const FORCE_REFRESH_EVERY_MS = 60_000;
let lastForcedRefresh = 0;

/**
 * The signed-in user's ID token, sent with every request to the server.
 *
 * The cached token is returned: Firebase renews it on its own a few minutes
 * before it expires. A forced refresh asks Google for a brand-new token, and
 * doing that on every request runs into the project's token quota
 * (auth/quota-exceeded), which then blocks signing in for everyone on that
 * project. So `forceRefresh` is honoured at most once a minute; in between,
 * the cached token is returned.
 */
export const getIdToken = async (
  forceRefresh = false,
): Promise<string | undefined> => {
  const user = getAuth().currentUser;
  if (!user) return undefined;
  const now = Date.now();
  const force =
    forceRefresh && now - lastForcedRefresh >= FORCE_REFRESH_EVERY_MS;
  if (force) lastForcedRefresh = now;
  return user.getIdToken(force);
};

// Function to retrieve an authenticated user
export const retrieveAuthenticatedUser = async (
  userId: string,
  claims: { [key: string]: boolean },
) => {
  let user: any = null;
  let theme: UserTheme = "Dark";
  const db = getFirestore();
  const q = query(
    collection(db, USERS),
    where("userId", "==", userId),
    limit(1),
  );
  const userDoc = await getDocsFromServer(q);
  if (userDoc.size !== 0) {
    const userData = userDoc.docs[0].data();
    user = {
      userId,
      imageUrl: userData.imageUrl,
      fName: userData.fName,
      lName: userData.lName,
      uname: userData.uname,
      email: userData.email,
      manageLock: !!claims.manageLock,
      copilot: !!claims.copilot,
      admin: !!claims.admin,
      rightPanel: userData.rightPanel,
      currentNode: userData.currentNode,
      claims,
      ...userData,
    };
    theme = userData.theme;
  }

  // Returning the user and theme
  return {
    user,
    theme,
  };
};
