import { admin, db } from "@components/lib/firestoreServer/admin";
import { ICollection, INode } from "@components/types/INode";
import { NextApiRequest, NextApiResponse } from "next";
import { ChromaClient } from "chromadb";
import { development } from "@components/lib/CONSTANTS";
import Cors from "cors";

import { embeddingFunctionDefault, openai } from "./openaiClient";

const url = `${process.env.CHROMA_PROTOCOL}://${process.env.CHROMA_HOST}:${process.env.CHROMA_PORT}`;

const getFullNodeStructure = (
  nodeData: INode,
  nodesByIds: { [nodeId: string]: INode },
) => {
  const extractTitles = (key: "specializations" | "generalizations") =>
    nodeData[key]
      ?.flatMap((c: ICollection) => c.nodes || [])
      ?.map(({ id }: { id: string }) => nodesByIds[id]?.title) || [];

  const extractPropTitles = (key: string) => {
    const inheritedProperty = !!nodeData.inheritance[key]?.ref;
    if (inheritedProperty) {
      return [];
    }
    return (
      nodeData.properties[key]
        ?.flatMap((c: ICollection) => c.nodes || [])
        ?.map(({ id }: { id: string }) => nodesByIds[id]?.title) || []
    );
  };

  const formatSection = (label: string, items: string[]) =>
    items.length ? `${label}:\n${items.join("\n")}` : "";

  const specializationText = formatSection(
    "Specializations",
    extractTitles("specializations"),
  );
  const generalizationsText = formatSection(
    "Generalizations",
    extractTitles("generalizations"),
  );
  const partsText = formatSection("Parts", extractPropTitles("parts"));
  const isPartOfText = formatSection(
    "Is Part Of",
    extractPropTitles("isPartOf"),
  );
  const descriptionRef = nodeData.inheritance?.description?.ref;
  const rawDescription = nodeData.properties?.description || "";
  const fullDescription = [
    !descriptionRef && !!rawDescription.trim()
      ? `Description:\n${rawDescription.trim()}`
      : "",
    specializationText || "",
    generalizationsText || "",
    partsText || "",
    isPartOfText || "",
  ]
    .filter((c) => !!c)
    .join("\n\n");
  return {
    id: nodeData.id,
    title: nodeData.title,
    content: `${fullDescription}`,
    nodeType: nodeData.nodeType,
  };
};
const createChunks = (elements: any[], chunkSize = 10): any[][] => {
  const chunks = [];
  for (let i = 0; i < elements.length; i += chunkSize) {
    chunks.push(elements.slice(i, i + chunkSize));
  }
  return chunks;
};

const sanitizeCollectionName = (title: string) => {
  return (
    title
      .trim()
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9._-]/g, "")
      .replace(/^[-_.]+/, "")
      .replace(/[-_.]+$/, "")
      .slice(0, 512) || "default_collection"
  );
};
const SECRET_CACHE_MS = 5 * 60 * 1000;
let cachedSecret: { secret: string; at: number } | null = null;

/**
 * The server-only secret the collab server presents, kept in Firestore
 * (`serverConfig/reindex`) where browsers are denied. The collab server
 * creates it at startup.
 */
async function reindexSecret(): Promise<string> {
  if (cachedSecret && Date.now() - cachedSecret.at < SECRET_CACHE_MS)
    return cachedSecret.secret;
  const snap = await db.collection("serverConfig").doc("reindex").get();
  const secret = snap.exists ? String(snap.data()?.secret || "") : "";
  cachedSecret = { secret, at: Date.now() };
  return secret;
}

const cors = Cors({
  origin: "*",
  methods: ["POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "x-reindex-secret"],
  optionsSuccessStatus: 200,
});
const runMiddleware = (req: any, res: any, fn: any) => {
  return new Promise((resolve, reject) => {
    fn(req, res, (result: any) => {
      if (result instanceof Error) {
        return reject(result);
      }
      return resolve(result);
    });
  });
};
async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await runMiddleware(req, res, cors);
    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method !== "POST") {
      return res.status(405).json({ error: "POST only" });
    }
    // The collab server presents its server-only secret. The app's own
    // callers (an accepted improvement, structured properties) have no access
    // to it, so a signed-in user's ID token is accepted instead.
    const given = req.headers["x-reindex-secret"];
    const expected = await reindexSecret();
    let allowed = typeof given === "string" && !!expected && given === expected;
    if (!allowed) {
      const authorization = req.headers.authorization;
      const bearer =
        typeof authorization === "string" &&
        authorization.startsWith("Bearer ")
          ? authorization.slice("Bearer ".length)
          : "";
      if (bearer) {
        try {
          await admin.auth().verifyIdToken(bearer);
          allowed = true;
        } catch {
          allowed = false;
        }
      }
    }
    if (!allowed) return res.status(401).json({ error: "not allowed" });
    const { nodeId, update, deleted } = req.body;

    const nodeDoc = await db.collection("nodes").doc(nodeId).get();

    const client = new ChromaClient({ path: url });

    const nodeData = nodeDoc.data() as INode;
    if (!nodeData) {
      throw new Error("empty");
    }
    let collectionName = "";
    if (nodeData.appName) {
      collectionName = development
        ? `ontology-dev-${sanitizeCollectionName(nodeData.appName)}`
        : `ontology-${sanitizeCollectionName(nodeData.appName)}`;
    } else {
      collectionName = development ? "ontology-dev" : "ontology";
    }

    let collection = await client.getOrCreateCollection({
      name: collectionName,
      embeddingFunction: embeddingFunctionDefault,
    });

    if (update) {
      const descriptionRef = nodeData.inheritance?.description?.ref;
      const rawDescription = nodeData.properties?.description || "";
      const pageContent = `${nodeData.title.toLowerCase()}${!descriptionRef && rawDescription.trim() ? `\ndescription::\n${rawDescription.trim().toLowerCase()}` : ""}`;

      const embeddingsResponse = await openai.embeddings.create({
        model: "text-embedding-3-large",
        input: pageContent,
      });
      if (embeddingsResponse.data.length > 0) {
        const _embedding = embeddingsResponse.data[0].embedding;

        await collection.upsert({
          documents: [pageContent.toLowerCase()],
          ids: [nodeId],
          metadatas: [
            {
              title: nodeData.title,
              id: nodeData.id,
              nodeType: nodeData.nodeType,
            },
          ],
          embeddings: [_embedding],
        });
      }
    } else if (deleted && nodeData.id) {
      await collection.delete({ ids: [nodeData.id] });
    }
    return res.status(200).json({});
  } catch (error) {
    console.error(error);
    return res.status(500).json({});
  }
}

export default handler;
