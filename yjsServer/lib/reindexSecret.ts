import { randomUUID } from "crypto";
import type { Firestore } from "firebase-admin/firestore";

import type { Logger } from "./types";

const CACHE_MS = 5 * 60 * 1000;

let cached: { secret: string; at: number } | null = null;

/**
 * The secret the collab server presents to the app's `/api/triggerChroma`.
 * It lives in Firestore (`serverConfig/reindex`), which both services can
 * read with their service accounts and browsers are denied. The first start
 * creates it; every later start reads it, so it also proves at startup that
 * the service account can use Firestore.
 */
export async function ensureReindexSecret(
  db: Firestore,
  logger: Logger = console,
): Promise<string> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.secret;
  const ref = db.collection("serverConfig").doc("reindex");
  const snap = await ref.get();
  let secret = snap.exists ? (snap.data()?.secret as string | undefined) : "";
  if (!secret) {
    secret = randomUUID();
    try {
      await ref.create({ secret, createdAt: new Date() });
      logger.info("created the reindex secret");
    } catch (error) {
      if (Number((error as { code?: string | number }).code) !== 6) throw error;
      const again = await ref.get();
      secret = (again.data()?.secret as string | undefined) || "";
      if (!secret) throw error;
    }
  }
  cached = { secret, at: Date.now() };
  return secret;
}
