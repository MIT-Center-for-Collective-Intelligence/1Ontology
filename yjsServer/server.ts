/**
 * The collaborative editing server for 1Ontology's text fields (titles,
 * descriptions and other text properties). See README.md.
 */
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

import { createApp } from "./lib/app";
import { initFirebase } from "./lib/firebase";
import { createFirestoreStore } from "./lib/firestoreStore";
import { ensureReindexSecret } from "./lib/reindexSecret";
import { createSearchIndex } from "./lib/searchIndex";

// `.env` sits beside the sources in a checkout and beside dist/ once built;
// the image has neither and uses the service's account.
const envFile = [path.join(__dirname, ".env"), path.join(__dirname, "..", ".env")]
  .find((file) => fs.existsSync(file));
if (envFile) dotenv.config({ path: envFile });

const port = Number(process.env.PORT) || 3003;
const logger = console;

async function main() {
  const { db, auth } = initFirebase(process.env, logger);
  const store = createFirestoreStore(db, { logger });
  // Reading (or creating) this secret proves at startup that the service
  // account can use Firestore: a revision that cannot fails its probe and
  // never takes traffic.
  const secret = await ensureReindexSecret(db, logger);
  // Accounts whose edits are logged but not counted, comma separated. Empty
  // by default; an edit is credited unless the deployment says otherwise.
  const noCreditUsers = (process.env.NO_CREDIT_USERS || "")
    .split(",")
    .map((uname) => uname.trim())
    .filter(Boolean);
  const app = createApp({
    store,
    verifyIdToken: (token) => auth.verifyIdToken(token),
    searchIndex: createSearchIndex({
      appUrl: process.env.APP_URL,
      getSecret: async () => secret,
      logger,
    }),
    config: { noCreditUsers },
    logger,
  });

  await app.listen(port);
  logger.info(`Listening on port ${port}`);

  // Cloud Run sends SIGTERM before stopping an instance: save everything.
  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal}: saving and closing`);
    try {
      await app.shutdown();
    } catch (error) {
      logger.error("shutdown failed", error);
    }
    process.exit(0);
  };
  process.on("SIGTERM", () => stop("SIGTERM"));
  process.on("SIGINT", () => stop("SIGINT"));
}

main().catch((error) => {
  logger.error("startup failed", error);
  process.exit(1);
});
