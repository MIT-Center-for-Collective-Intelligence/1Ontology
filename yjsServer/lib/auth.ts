import type { Store, User, UserData } from "./types";

/**
 * Who is connecting: the browser sends its Firebase ID token, the server
 * verifies it and finds the user's `users` document by uid, as the app's API
 * does (src/middlewares/fbAuth.ts). Users are cached for a few minutes; the
 * token is verified on every connection.
 */

const USER_CACHE_MS = 5 * 60 * 1000;

export class AuthError extends Error {}

export type VerifyIdToken = (token: string) => Promise<{ uid?: string }>;

export interface Authenticator {
  (token: string): Promise<User>;
}

export function createAuthenticator({
  verifyIdToken,
  store,
}: {
  verifyIdToken: VerifyIdToken;
  store: Pick<Store, "getUserByUid">;
}): Authenticator {
  const cache = new Map<string, { user: User; at: number }>();
  return async function authenticate(token) {
    if (!token) throw new AuthError("no token");
    let decoded: { uid?: string };
    try {
      decoded = await verifyIdToken(token);
    } catch (error) {
      throw new AuthError(
        (error as { code?: string }).code || "invalid token",
      );
    }
    const uid = decoded && decoded.uid;
    if (!uid) throw new AuthError("no uid");
    const cached = cache.get(uid);
    if (cached && Date.now() - cached.at < USER_CACHE_MS) return cached.user;
    const data = (await store.getUserByUid(uid)) as UserData | null;
    if (!data || !data.uname) throw new AuthError("no user");
    const user: User = {
      uid,
      uname: data.uname,
      fullname:
        [data.fName, data.lName].filter(Boolean).join(" ") || data.uname,
      manageLock: !!data.manageLock,
    };
    cache.set(uid, { user, at: Date.now() });
    return user;
  };
}
