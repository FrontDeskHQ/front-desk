import { createHash } from "node:crypto";

import { QdrantClient } from "@qdrant/js-client-rest";
import { z } from "zod";

import { EMBEDDING_DIMENSIONS } from "./model";

/**
 * The gists of every concern, searchable by meaning. It only finds concerns:
 * gists, states and loops are always read from the API, so a stale or orphaned
 * point can't mislead a run.
 */
const COLLECTION = "concerns-v1";

const payloadSchema = z.object({ concernId: z.string() });

export interface IndexedConcern {
  concernId: string;
  gist: string;
  organizationId: string;
  vector: number[];
}

const client = new QdrantClient({
  apiKey: process.env.QDRANT_API_KEY,
  url: process.env.QDRANT_URL ?? "http://localhost:6333",
});

/**
 * Qdrant ids must be UUIDs. The gist is part of it, so that a run whose save is
 * refused can't overwrite the vector of the one that was saved.
 */
const pointId = ({ concernId, gist }: IndexedConcern): string => {
  const hex = createHash("sha256")
    .update(`${concernId}\n${gist}`)
    .digest("hex");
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
  await client.createPayloadIndex(COLLECTION, {
    field_name: "organizationId",
    field_schema: "keyword",
    wait: true,
  });
};

export const indexConcerns = async (
  concerns: IndexedConcern[]
): Promise<void> => {
  if (concerns.length === 0) {
    return;
  }
  await client.upsert(COLLECTION, {
    points: concerns.map((concern) => ({
      id: pointId(concern),
      payload: {
        concernId: concern.concernId,
        organizationId: concern.organizationId,
      },
      vector: concern.vector,
    })),
    wait: true,
  });
};

/** The workspace's concerns, closest first. */
export const findSimilarConcerns = async (
  vector: number[],
  { limit, organizationId }: { limit: number; organizationId: string }
): Promise<string[]> => {
  const { points } = await client.query(COLLECTION, {
    filter: {
      must: [{ key: "organizationId", match: { value: organizationId } }],
    },
    limit,
    query: vector,
    with_payload: true,
  });
  // A concern has a point for every gist it has had.
  return [
    ...new Set(
      points.map((point) => payloadSchema.parse(point.payload).concernId)
    ),
  ];
};
