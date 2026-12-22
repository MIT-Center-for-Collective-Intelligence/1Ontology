import type { NextApiRequest, NextApiResponse } from "next";
import fbAuth, { CustomNextApiRequest } from "@components/middlewares/fbAuth";
import { db } from "@components/lib/firestoreServer/admin";
import { NODES } from "@components/lib/firestoreClient/collections";
import { canOpenOntology } from "@components/lib/review/access";
import {
  OUTLINE_FIELDS,
  RawNode,
  isListable,
  outlineChildIds,
  outlineLevel,
} from "@components/lib/outline/outlineLevel";

/** Documents per batched read. */
const CHUNK = 100;

/**
 * GET ?appName=…&nodeId=…: one level of the outline, the node and its
 * children, with only the fields the outline's rows are built from (see
 * lib/outline/outlineLevel). A GET, as it only reads: it is opened, and read
 * ahead on hover, far too often to be logged as a request.
 */
async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).end();
  }
  const appName = req.query.appName;
  const nodeId = req.query.nodeId;
  if (typeof appName !== "string" || !appName)
    return res.status(400).json({ error: "appName is required" });
  if (typeof nodeId !== "string" || !nodeId)
    return res.status(400).json({ error: "nodeId is required" });
  const uname = (req as CustomNextApiRequest).user?.userData?.uname;
  if (!canOpenOntology(appName, uname))
    return res.status(403).json({ error: "Forbidden" });

  try {
    const readOptions = { fieldMask: [...OUTLINE_FIELDS] };
    const [snap] = await db.getAll(
      db.collection(NODES).doc(nodeId),
      readOptions,
    );
    const parent = snap.exists
      ? ({ id: snap.id, ...snap.data() } as RawNode)
      : undefined;
    if (!parent || !isListable(parent, appName))
      return res.status(404).json({ error: "Node not found" });

    const ids = outlineChildIds(parent);
    const childById: Record<string, RawNode> = {};
    for (let i = 0; i < ids.length; i += CHUNK) {
      const refs = ids
        .slice(i, i + CHUNK)
        .map((id) => db.collection(NODES).doc(id));
      const docs = await db.getAll(...refs, readOptions);
      for (const d of docs)
        if (d.exists) childById[d.id] = { id: d.id, ...d.data() };
    }

    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json(outlineLevel(parent, childById, appName));
  } catch (error: any) {
    console.error("outline level error", error);
    return res.status(500).json({ error: "Internal error" });
  }
}

export default fbAuth(handler);
