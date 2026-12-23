import { google } from "@ai-sdk/google";
import { embedMany } from "ai";

export const EMBEDDING_DIMENSIONS = 3072;

/** One vector per text, in order. At this size Gemini returns unit vectors. */
export const embedTexts = async (texts: string[]): Promise<number[][]> => {
  if (texts.length === 0) {
    return [];
  }
  const { embeddings } = await embedMany({
    model: google.embedding("gemini-embedding-001"),
    providerOptions: { google: { taskType: "SEMANTIC_SIMILARITY" } },
    values: texts,
  });
  return embeddings;
};
