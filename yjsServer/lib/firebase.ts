import {
  applicationDefault,
  cert,
  initializeApp,
  type App,
  type ServiceAccount,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

import type { Logger } from "./types";

/**
 * Connects to Firebase.
 *
 * On Cloud Run the service's own account is used (no key file): set
 * FIREBASE_PROJECT_ID to the Firebase project the service reads and writes,
 * and give the service account access to it.
 *
 * On a laptop, FIREBASE_ENV=dev or FIREBASE_ENV=prod picks the service-account
 * key in yjsServer/.env (DEV_ONTOLOGY_CRED_* or PROD_ONTOLOGY_CRED_*). That
 * file is never copied into the image (.dockerignore).
 */
export function initFirebase(
  env: NodeJS.ProcessEnv = process.env,
  logger: Logger = console,
): { app: App; db: Firestore; auth: Auth; projectId: string } {
  const prefix = { dev: "DEV", prod: "PROD" }[env.FIREBASE_ENV as string];
  let credential;
  let projectId = env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT;
  if (prefix && env[`${prefix}_ONTOLOGY_CRED_PRIVATE_KEY`]) {
    const v = (name: string) => env[`${prefix}_ONTOLOGY_CRED_${name}`] || "";
    credential = cert({
      type: v("TYPE"),
      project_id: v("PROJECT_ID"),
      private_key_id: v("PRIVATE_KEY_ID"),
      private_key: v("PRIVATE_KEY").replace(/\\n/g, "\n"),
      client_email: v("CLIENT_EMAIL"),
      client_id: v("CLIENT_ID"),
      auth_uri: v("AUTH_URI"),
      token_uri: v("TOKEN_URI"),
      auth_provider_x509_cert_url: v("AUTH_PROVIDER_X509_CERT_URL"),
      client_x509_cert_url: v("CLIENT_X509_CERT_URL"),
    } as ServiceAccount);
    projectId = v("PROJECT_ID");
  } else {
    credential = applicationDefault();
  }
  if (!projectId)
    throw new Error(
      "Set FIREBASE_PROJECT_ID (or FIREBASE_ENV=dev|prod locally).",
    );
  const app = initializeApp({ credential, projectId });
  const db = getFirestore(app);
  db.settings({ ignoreUndefinedProperties: true });
  logger.info(
    `Firebase project ${projectId} (${prefix ? `${env.FIREBASE_ENV} key` : "service account"})`,
  );
  return { app, db, auth: getAuth(app), projectId };
}
