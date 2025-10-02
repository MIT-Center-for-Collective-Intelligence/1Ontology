import { NextApiRequest, NextApiResponse } from "next";
import { ChromaClient, IncludeEnum, OpenAIEmbeddingFunction } from "chromadb";
import Cors from "cors";
import { openai } from "./helpers";
import { db } from "@components/lib/firestoreServer/admin";
const url = `${process.env.CHROMA_PROTOCOL}://${process.env.CHROMA_HOST}:${process.env.CHROMA_PORT}`;

function cosineSimilarity(vecA: number[], vecB: number[]) {
  if (vecA.length !== vecB.length) {
    throw new Error("Embedding vectors must have the same length.");
  }
  const dot = vecA.reduce((acc, val, idx) => acc + val * vecB[idx], 0);
  const normA = Math.sqrt(vecA.reduce((acc, val) => acc + val * val, 0));
  const normB = Math.sqrt(vecB.reduce((acc, val) => acc + val * val, 0));
  if (normA === 0 || normB === 0) {
    throw new Error("Cannot compute similarity for zero-length embeddings.");
  }
  return dot / (normA * normB);
}

const cors = Cors({
  origin: "*",
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"],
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
    const { query, skillsFuture, appName, resultsNum = 5, nodeType } = req.body;

    await runMiddleware(req, res, cors);
    const storedNodes = [];
    const embeddingsDocs = await db.collection("embeddings").get();
    for (let embeddingDoc of embeddingsDocs.docs) {
      const embeddingData = embeddingDoc.data();
      storedNodes.push(embeddingData);
    }
    /*    const collection = await client.getOrCreateCollection({
      name: collectionName,
      embeddingFunction,
    });
 */
    const embeddingResponse = await openai.embeddings.create({
      model: "text-embedding-3-large",
      input: query,
    });
    const embeddedQuery = embeddingResponse.data[0].embedding;

    /* await collection.get({
      include: [IncludeEnum.Embeddings],
    }); */

    let results: any[] = [];
    for (let node of storedNodes as any) {
      const similarity = cosineSimilarity(node.embedding, embeddedQuery);
      results.push({
        similarity,
        id: node.id,
        title: node.title,
      });
    }

    // Sort descending by similarity
    results.sort((a, b) => b.similarity - a.similarity);
    console.log(query);
    // Take top N results
    const topResults = results.slice(0, resultsNum);
    console.log(topResults);
    return res.status(200).json({ results: topResults });
  } catch (error) {
    console.error(error);
    return res.status(500).json({});
  }
}

export default handler;
