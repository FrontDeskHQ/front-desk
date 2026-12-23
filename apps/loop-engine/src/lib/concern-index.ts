import { createHash } from "node:crypto";

import { QdrantClient } from "@qdrant/js-client-rest";
import { z } from "zod";

import { EMBEDDING_DIMENSIONS } from "./embedding";

/**
 * The gists of every concern, searchable by meaning. It only finds concerns:
 * gists, states and loops are always read from the API, so a stale or orphaned
 * point can't mislead a run.
 */
const COLLECTION = "concerns-v1";

const payloadSchema = z.object({ concernId: z.string() });

export interface IndexedConcern {
  concernId: string;
  organizationId: string;
  threadId: string;
  vector: number[];
}

const client = new QdrantClient({
  apiKey: process.env.QDRANT_API_KEY,
  url: process.env.QDRANT_URL ?? "http://localhost:6333",
});

/** Qdrant ids must be UUIDs. The same concern always lands on the same point. */
const pointId = (concernId: string): string => {
  const hex = createHash("sha256").update(concernId).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
};

/** Creates the collection on first boot. Safe to run from several engines. */
export const ensureConcernIndex = async (): Promise<void> => {
  const { exists } = await client.collectionExists(COLLECTION);
  if (!exists) {
    try {
      await client.createCollection(COLLECTION, {
        quantization_config: { scalar: { always_ram: true, type: "int8" } },
        vectors: {
          distance: "Cosine",
          on_disk: true,
          size: EMBEDDING_DIMENSIONS,
        },
      });
    } catch (error) {
      // Another engine may have created it in the meantime.
      if (!(await client.collectionExists(COLLECTION)).exists) {
        throw error;
      }
    }
  }
  for (const field of ["organizationId", "threadId"]) {
    await client.createPayloadIndex(COLLECTION, {
      field_name: field,
      field_schema: "keyword",
      wait: true,
    });
  }
};

export const indexConcerns = async (
  concerns: IndexedConcern[]
): Promise<void> => {
  if (concerns.length === 0) {
    return;
  }
  await client.upsert(COLLECTION, {
    points: concerns.map(({ vector, ...payload }) => ({
      id: pointId(payload.concernId),
      payload,
      vector,
    })),
    wait: true,
  });
};

/** Concerns on the workspace's other threads, closest first. */
export const findSimilarConcerns = async (
  vector: number[],
  {
    limit,
    organizationId,
    threadId,
  }: { limit: number; organizationId: string; threadId: string }
): Promise<string[]> => {
  const { points } = await client.query(COLLECTION, {
    filter: {
      must: [{ key: "organizationId", match: { value: organizationId } }],
      must_not: [{ key: "threadId", match: { value: threadId } }],
    },
    limit,
    query: vector,
    with_payload: true,
  });
  return points.map((point) => payloadSchema.parse(point.payload).concernId);
};
