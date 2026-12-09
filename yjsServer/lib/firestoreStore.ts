import {
  FieldPath,
  FieldValue,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
} from "firebase-admin/firestore";

import { planInheritanceBreak } from "./inheritance";
import { micros, UPDATE_TIME } from "./types";
import type {
  ChangeLog,
  Contribution,
  Logger,
  NodeData,
  SavedState,
  Store,
} from "./types";

/** The collections the server uses. */
const NODES = "nodes";
const USERS = "users";
const NODE_LOGS = "nodeLogs";
/** The Yjs state of each field, so browsers merge cleanly after a restart. */
const YJS_STATES = "yjsStates";
const BATCH_LIMIT = 400;

/** A node with when Firestore last changed it. */
function nodeOf(snap: DocumentSnapshot): NodeData | null {
  if (!snap.exists) return null;
  const node = { id: snap.id, ...snap.data() } as NodeData;
  node[UPDATE_TIME] = micros(snap.updateTime) ?? undefined;
  return node;
}

/** The `nodeLogs` document id of one editing session. */
const logId = (log: ChangeLog): string =>
  `${log.nodeId}-${encodeURIComponent(log.modifiedProperty)}-${log.sessionId}`;

/** Where a field's text is kept on its node. */
export const fieldPath = (
  property: string,
  structured: boolean,
): FieldPath =>
  property === "title"
    ? new FieldPath("title")
    : new FieldPath(structured ? "textValue" : "properties", property);

export interface FirestoreStore extends Store {
  getNode(nodeId: string): Promise<NodeData | null>;
}

/**
 * Everything the server reads and writes in Firestore. Tests use an
 * in-memory store with the same methods (test/fakeStore.ts).
 */
export function createFirestoreStore(
  db: Firestore,
  { logger = console }: { logger?: Logger } = {},
): FirestoreStore {
  const nodes = db.collection(NODES);

  const getNode = async (nodeId: string) =>
    nodeOf(await nodes.doc(nodeId).get());

  return {
    getNode,

    async getUserByUid(uid) {
      const snap = await db
        .collection(USERS)
        .where("userId", "==", uid)
        .limit(1)
        .get();
      return snap.empty ? null : snap.docs[0]!.data();
    },

    async saveText(nodeId, property, structured, text) {
      const result = await nodes
        .doc(nodeId)
        .update(fieldPath(property, structured), text);
      return micros(result.writeTime);
    },

    async loadState(key) {
      const snap = await db.collection(YJS_STATES).doc(key).get();
      if (!snap.exists) return null;
      const data = snap.data();
      if (!data || !data.state) return null;
      const saved: SavedState = {
        state: new Uint8Array(data.state as Uint8Array),
        text: data.text,
        owners: data.owners,
      };
      return saved;
    },

    async saveState(key, state, text, owners) {
      await db
        .collection(YJS_STATES)
        .doc(key)
        .set({
          state: Buffer.from(state),
          text,
          owners,
          updatedAt: FieldValue.serverTimestamp(),
        });
    },

    async deleteState(key) {
      await db.collection(YJS_STATES).doc(key).delete();
    },

    watchNode(nodeId, onNode) {
      return nodes.doc(nodeId).onSnapshot(
        (snap) => onNode(nodeOf(snap)),
        (error) => logger.error(`watching node ${nodeId} failed`, error),
      );
    },

    /**
     * Appends the session's log under an id derived from the session, so a
     * retry writes the same entry instead of a second one. Firestore's
     * transient errors are retried; a conflict means it is already written.
     */
    async writeLog(log: ChangeLog) {
      const id = logId(log);
      const doc = db.collection(NODE_LOGS).doc(id);
      for (let attempt = 0; ; attempt++) {
        try {
          await doc.create(log as DocumentData);
          return true;
        } catch (error) {
          const code = Number((error as { code?: string | number }).code);
          if (code === 6) return false; // ALREADY_EXISTS
          if (attempt >= 2 || ![4, 8, 10, 14].includes(code)) throw error;
          await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
        }
      }
    },

    /**
     * As the API does for an edit, plus one reputation point — exactly once
     * per session, in one transaction: a marker under the user names the
     * session, so a retry neither credits it twice nor loses it.
     */
    async recordContribution({
      uname,
      nodeId,
      property,
      sessionId,
    }: Contribution) {
      const user = db.collection(USERS).doc(uname);
      const marker = user.collection("contributions").doc(sessionId);
      await db.runTransaction(async (transaction) => {
        if ((await transaction.get(marker)).exists) return;
        transaction.set(marker, { nodeId, property, at: new Date() });
        transaction.update(
          nodes.doc(nodeId),
          new FieldPath("contributors"),
          FieldValue.arrayUnion(uname),
          new FieldPath("contributorsByProperty", property),
          FieldValue.arrayUnion(uname),
        );
        transaction.update(user, {
          reputations: FieldValue.increment(1),
          lasChangeMadeAt: new Date(),
        });
      });
    },

    async breakInheritance(nodeId, property) {
      const writes = await planInheritanceBreak({ nodeId, property, getNode });
      for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
        const batch = db.batch();
        for (const w of writes.slice(i, i + BATCH_LIMIT))
          batch.update(
            nodes.doc(w.nodeId),
            new FieldPath("inheritance", property, "ref"),
            w.ref,
            new FieldPath("inheritance", property, "title"),
            w.title,
          );
        await batch.commit();
      }
    },
  };
}

export { YJS_STATES };
