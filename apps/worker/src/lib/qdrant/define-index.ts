import { createHash } from "node:crypto";

import { log } from "@workspace/utils/logging";
import { z } from "zod";

import { errorFields } from "../logging";
import { qdrantClient } from "./client";

/**
 * One vector index over one entity kind (see [Index](../../../../CONTEXT.md)).
 *
 * Every collection FrontDesk keeps in Qdrant is an instantiation of this module
 * rather than a module of its own: the collection bootstrap, point identity,
 * organization scoping, filter construction, payload decoding and error
 * contract are the same work in every case, and only the descriptor differs.
 *
 * **Error contract.** Everything here throws on a backend failure. An empty
 * result means "nothing matched" and never "the backend is unreachable", so a
 * caller storing a match can tell the two apart and never clears a valid lead
 * on a failed search. {@link VectorIndex.ensure} is the one exception — boot
 * wants to decide for itself whether to continue, so it returns a boolean.
 *
 * **Organization scoping** is applied by this module, not by callers.
 */

/**
 * The slice of Qdrant's live `quantization_config` that
 * {@link VectorIndex.ensure}'s reconcile compares against. Parsed rather than
 * asserted because it is an external response: anything else — a different
 * quantization mode, a shape a future Qdrant returns — falls through as "does
 * not match" instead of reading fields off an unchecked value.
 */
const scalarQuantizationSchema = z.object({
  scalar: z
    .object({
      always_ram: z.boolean().nullish(),
      memory: z.string().nullish(),
      quantile: z.number().nullish(),
      type: z.string().nullish(),
    })
    .optional(),
});

/** A value a payload field can be matched on. */
type MatchValue = string | number | boolean;

/**
 * Payload-keyed filter. A scalar matches that value; an array matches any of
 * them. Keyed off the payload type so a misspelled field is a type error rather
 * than a filter that silently matches everything.
 */
export type PayloadFilter<TPayload> = {
  [K in keyof TPayload]?: MatchValue | MatchValue[];
};

export interface SearchHit<TPayload> {
  score: number;
  payload: TPayload;
}

export interface SearchOptions<TPayload> {
  organizationId: string;
  limit?: number;
  scoreThreshold?: number;
  /** Extra conditions the hit must satisfy. */
  where?: PayloadFilter<TPayload>;
  /** Conditions that disqualify a hit (e.g. a PR already linked to the thread). */
  exclude?: PayloadFilter<TPayload>;
}

export interface ScrollOptions<TPayload> {
  organizationId: string;
  limit?: number;
  where?: PayloadFilter<TPayload>;
  exclude?: PayloadFilter<TPayload>;
}

export interface CollectionDescriptor<
  TPayload,
  TKeyFields extends keyof TPayload,
  TSparse extends boolean = false,
> {
  /** Qdrant collection name, including its version suffix. */
  name: string;
  dimensions: number;
  /**
   * The fields that identify a point, and how they become a Qdrant point id.
   * Deterministic by construction: re-indexing the same entity overwrites in
   * place instead of accumulating a second point for it.
   *
   * Returns `null` only where the identity itself can be malformed (message
   * ULIDs); callers that must tolerate that use {@link VectorIndex.pointIdFor}.
   */
  key: (fields: Pick<TPayload, TKeyFields>) => string | null;
  payloadIndexes: {
    field: keyof TPayload & string;
    schema: "keyword" | "integer" | "bool";
  }[];
  /**
   * Declare for a hybrid collection: a named `dense` vector plus a `bm25`
   * sparse vector, searched together with reciprocal-rank fusion. Omit for a
   * single unnamed cosine vector.
   */
  sparse?: TSparse;
}

export type UpsertPoint<
  TPayload,
  TSparse extends boolean,
> = TSparse extends true
  ? { vector: number[]; text: string; payload: TPayload }
  : { vector: number[]; payload: TPayload };

export interface VectorIndex<
  TPayload,
  TKeyFields extends keyof TPayload,
  TSparse extends boolean = false,
> {
  readonly name: string;
  readonly dimensions: number;

  /**
   * Create the collection and its payload indexes if absent. Returns whether the
   * collection is usable rather than throwing, so boot can report every
   * collection's readiness before refusing to start.
   */
  ensure(): Promise<boolean>;

  /** The point id for these key fields, or null when the key is malformed. */
  pointIdFor(fields: Pick<TPayload, TKeyFields>): string | null;

  /** The stored payload, or null when this entity was never indexed. */
  get(fields: Pick<TPayload, TKeyFields>): Promise<TPayload | null>;

  upsert(point: UpsertPoint<TPayload, TSparse>): Promise<void>;
  upsertBatch(points: UpsertPoint<TPayload, TSparse>[]): Promise<void>;

  /**
   * Update payload fields in place, without re-embedding. Identity fields and
   * `organizationId` are not patchable: rewriting them would move the point out
   * from under its own id, or hand it to another organization's filter.
   */
  patch(
    fields: Pick<TPayload, TKeyFields>,
    values: Partial<Omit<TPayload, TKeyFields | "organizationId">>
  ): Promise<void>;

  remove(fields: Pick<TPayload, TKeyFields>): Promise<void>;
  /** Remove every point matching a filter (org scoping still applied). */
  removeWhere(options: ScrollOptions<TPayload>): Promise<void>;

  /** Rank points by similarity to a query vector. Throws on backend failure. */
  search(
    vector: number[],
    options: SearchOptions<TPayload>
  ): Promise<SearchHit<TPayload>[]>;

  /**
   * Dense + bm25 with reciprocal-rank fusion. The raw query text is required
   * because the sparse leg matches on terms, not on the vector.
   */
  hybrid(
    query: { vector: number[]; text: string },
    options: SearchOptions<TPayload>
  ): Promise<SearchHit<TPayload>[]>;

  /**
   * One page of payloads matching a filter, unranked — at most `limit` of them
   * (50 by default), with no way to tell a full page from a truncated one.
   * Callers read a bounded set (a page's chunks); nothing here needs to walk a
   * whole collection, so there is no cursor to expose.
   */
  scroll(options: ScrollOptions<TPayload>): Promise<TPayload[]>;
}

/**
 * Qdrant point ids must be an unsigned integer or a UUID string. Hash the parts
 * that identify an entity and format the digest as a UUID, so the same entity
 * always lands on the same point while two organizations mirroring the same
 * upstream entity never collide.
 */
export const uuidFromParts = (...parts: (string | number)[]): string => {
  const hex = createHash("sha256").update(parts.join(":")).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
};

export class VectorIndexError extends Error {
  readonly collection: string;
  readonly operation: string;

  constructor(collection: string, operation: string, cause: unknown) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    super(`${collection}.${operation} failed: ${detail}`);
    this.name = "VectorIndexError";
    this.collection = collection;
    this.operation = operation;
    this.cause = cause;
  }
}

/**
 * Qdrant answers "this already exists" with a 409, and its client surfaces the
 * status inconsistently across transports — so fall back to the message.
 */
const isAlreadyExists = (error: unknown): boolean => {
  const status = (error as { status?: unknown } | null)?.status;
  if (status === 409) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes("already exists");
};

type QdrantCondition =
  | { key: string; match: { value: MatchValue } }
  | { key: string; match: { any: MatchValue[] } };

const toConditions = <TPayload>(
  filter: PayloadFilter<TPayload> | undefined
): QdrantCondition[] => {
  if (!filter) {
    return [];
  }
  const conditions: QdrantCondition[] = [];
  for (const [field, value] of Object.entries(filter)) {
    if (value === undefined) {
      continue;
    }
    if (Array.isArray(value)) {
      // An empty set constrains nothing; emitting it would match no points.
      if (value.length > 0) {
        conditions.push({ key: field, match: { any: value } });
      }
      continue;
    }
    conditions.push({ key: field, match: { value: value as MatchValue } });
  }
  return conditions;
};

const buildFilter = <TPayload>(options: {
  organizationId: string;
  where?: PayloadFilter<TPayload>;
  exclude?: PayloadFilter<TPayload>;
}) => {
  const must: QdrantCondition[] = [
    { key: "organizationId", match: { value: options.organizationId } },
    ...toConditions(options.where),
  ];
  const mustNot = toConditions(options.exclude);
  return {
    must,
    must_not: mustNot.length > 0 ? mustNot : undefined,
  };
};

export const defineIndex = <
  TPayload extends { organizationId: string },
  TKeyFields extends keyof TPayload,
  TSparse extends boolean = false,
>(
  descriptor: CollectionDescriptor<TPayload, TKeyFields, TSparse>,
  client = qdrantClient
): VectorIndex<TPayload, TKeyFields, TSparse> => {
  const { name, dimensions, sparse } = descriptor;

  const fail = (operation: string, cause: unknown): never => {
    throw new VectorIndexError(name, operation, cause);
  };

  const requirePointId = (
    fields: Pick<TPayload, TKeyFields>,
    operation: string
  ): string => {
    const id = descriptor.key(fields);
    if (!id) {
      return fail(operation, new Error("Point key could not be derived"));
    }
    return id;
  };

  /**
   * Qdrant types the payload as nullable. A point with a missing payload is
   * unusable as evidence, and surfacing it as a TypeError would read to the
   * caller as "search failed" and trigger a retry — so drop it instead.
   */
  const decodeHits = (
    points: { id: string | number; score: number; payload?: unknown }[],
    operation: string
  ): SearchHit<TPayload>[] =>
    points.flatMap((point) => {
      const payload = point.payload as TPayload | null | undefined;
      if (!payload) {
        log.warn({
          action: "worker.qdrant",
          operation,
          collection: name,
          pointId: String(point.id),
          outcome: "skipped_missing_payload",
        });
        return [];
      }
      return [{ payload, score: point.score }];
    });

  const collectionExists = async (): Promise<boolean> => {
    const collections = await client.getCollections();
    return collections.collections.some((c) => c.name === name);
  };

  /**
   * Keeps the RAM-resident copy of a 3072-dimension vector to a quarter of its
   * float32 size: an int8 quantized copy is pinned in memory and the originals
   * are served from mmap, read back only to rescore the shortlist.
   *
   * `indexing_threshold` must stay above zero. Quantized vectors are produced by
   * the same optimizer pass that builds the HNSW graph, so a collection that
   * never indexes never quantizes either, and the config below would be inert.
   * It also keeps search off a full scan, which with on-disk originals would
   * pull the entire collection through the page cache on every query.
   */
  const INDEXING_THRESHOLD = 20_000;

  /**
   * Clips the top and bottom percentile so a single outlier dimension does not
   * stretch the int8 range for every other one.
   */
  const QUANTIZATION_QUANTILE = 0.99;

  const quantizationConfig = {
    scalar: {
      always_ram: true,
      quantile: QUANTIZATION_QUANTILE,
      type: "int8" as const,
    },
  };

  /** The `VectorsConfigDiff` key for this collection's dense vector. */
  const denseVectorKey = sparse ? "dense" : "";

  /**
   * Whether a collection's live quantization matches {@link quantizationConfig}
   * field by field. A looser "is anything configured at all" test would let the
   * constants above be retuned without existing collections ever picking the new
   * values up, which is the one thing a reconcile is for.
   *
   * `always_ram` is the legacy spelling of `memory: "pinned"`. Qdrant 1.16
   * round-trips it unchanged, but a later version that normalizes it would
   * otherwise read as a permanent mismatch and re-PATCH on every boot.
   */
  const quantizationMatches = (current: unknown): boolean => {
    const parsed = scalarQuantizationSchema.safeParse(current);

    if (!parsed.success || !parsed.data.scalar) {
      // Absent, malformed, or a different mode (product/binary) that has no
      // `scalar` key.
      return false;
    }

    const { scalar } = parsed.data;

    const pinned = scalar.always_ram === true || scalar.memory === "pinned";

    // Qdrant stores the quantile as an f32, so a round-trip can land a hair off
    // the literal above. Comparing exactly would re-PATCH forever.
    const quantileMatches =
      typeof scalar.quantile === "number" &&
      Math.abs(scalar.quantile - QUANTIZATION_QUANTILE) < 1e-6;

    return scalar.type === "int8" && quantileMatches && pinned;
  };

  /**
   * Bring an existing collection up to the memory config above. No-op once it
   * already matches, so this is safe to call on every boot.
   */
  const reconcileMemoryConfig = async (): Promise<void> => {
    const info = await client.getCollection(name);
    const { config } = info;

    const vectorParams = sparse
      ? (config.params.vectors as Record<string, { on_disk?: boolean | null }>)
          ?.dense
      : (config.params.vectors as { on_disk?: boolean | null } | undefined);

    const alreadyApplied =
      quantizationMatches(config.quantization_config) &&
      vectorParams?.on_disk === true &&
      config.optimizer_config.indexing_threshold === INDEXING_THRESHOLD;

    if (alreadyApplied) {
      return;
    }

    await client.updateCollection(name, {
      optimizers_config: { indexing_threshold: INDEXING_THRESHOLD },
      quantization_config: quantizationConfig,
      vectors: { [denseVectorKey]: { on_disk: true } },
    });

    log.info({
      action: "worker.qdrant",
      operation: "collection.reconcile_memory_config",
      collection: name,
      indexingThreshold: INDEXING_THRESHOLD,
      quantization: "int8",
      vectorsOnDisk: true,
    });
  };

  const toVector = (point: UpsertPoint<TPayload, TSparse>) => {
    const dense = point.vector;
    if (!sparse) {
      return dense;
    }
    const { text } = point as { text: string };
    return { bm25: { model: "qdrant/bm25" as const, text }, dense };
  };

  return {
    name,
    dimensions,

    async ensure(): Promise<boolean> {
      try {
        if (!(await collectionExists())) {
          try {
            await client.createCollection(name, {
              optimizers_config: { indexing_threshold: INDEXING_THRESHOLD },
              quantization_config: quantizationConfig,
              ...(sparse
                ? {
                    sparse_vectors: { bm25: { modifier: "idf" as const } },
                    vectors: {
                      dense: {
                        distance: "Cosine" as const,
                        on_disk: true,
                        size: dimensions,
                      },
                    },
                  }
                : {
                    vectors: {
                      distance: "Cosine" as const,
                      on_disk: true,
                      size: dimensions,
                    },
                  }),
            });

            log.info({
              action: "worker.qdrant",
              operation: "collection.create",
              collection: name,
              embeddingDimensions: dimensions,
            });
          } catch (createError) {
            // Workers boot concurrently and all race to create the same
            // collection. Losing that race is success, not a failed ensure — but
            // only if the collection is actually there now.
            if (!(await collectionExists())) {
              throw createError;
            }
          }
        }

        // Collections created before quantization was introduced still hold
        // full float32 vectors in RAM, and a create-time config reaches only new
        // ones. Patch them in place instead — Qdrant re-quantizes on the next
        // optimizer pass, with no re-upload from our side. Guarded on the
        // current config because an unconditional PATCH on every worker boot
        // would restart that pass each time.
        await reconcileMemoryConfig();

        // Reconciled on every boot, not only on creation: a descriptor can gain
        // a payload index, and a create that died mid-loop leaves the rest
        // missing. Qdrant reports an index that already exists as a conflict
        // rather than skipping it, so treat that as done.
        for (const index of descriptor.payloadIndexes) {
          try {
            await client.createPayloadIndex(name, {
              field_name: index.field,
              field_schema: index.schema,
            });
          } catch (indexError) {
            if (!isAlreadyExists(indexError)) {
              throw indexError;
            }
          }
        }

        return true;
      } catch (error) {
        log.error({
          action: "worker.qdrant",
          operation: "collection.ensure",
          collection: name,
          error: errorFields(error),
        });
        return false;
      }
    },

    pointIdFor(fields) {
      return descriptor.key(fields);
    },

    async get(fields) {
      const id = requirePointId(fields, "get");
      try {
        const points = await client.retrieve(name, {
          ids: [id],
          with_payload: true,
        });
        const point = points[0];
        return point ? (point.payload as unknown as TPayload) : null;
      } catch (error) {
        return fail("get", error);
      }
    },

    async upsert(point) {
      await this.upsertBatch([point]);
    },

    async upsertBatch(points) {
      if (points.length === 0) {
        return;
      }
      try {
        await client.upsert(name, {
          points: points.map((point) => ({
            id: requirePointId(
              point.payload as Pick<TPayload, TKeyFields>,
              "upsert"
            ),
            payload: point.payload as unknown as Record<string, unknown>,
            vector: toVector(point),
          })),
          wait: true,
        });
      } catch (error) {
        if (error instanceof VectorIndexError) {
          throw error;
        }
        return fail("upsert", error);
      }
    },

    async patch(fields, values) {
      const id = requirePointId(fields, "patch");
      try {
        await client.setPayload(name, {
          payload: values as Record<string, unknown>,
          points: [id],
          wait: true,
        });
      } catch (error) {
        return fail("patch", error);
      }
    },

    async remove(fields) {
      const id = requirePointId(fields, "remove");
      try {
        await client.delete(name, { points: [id], wait: true });
      } catch (error) {
        return fail("remove", error);
      }
    },

    async removeWhere(options) {
      try {
        await client.delete(name, {
          filter: buildFilter(options),
          wait: true,
        });
      } catch (error) {
        return fail("removeWhere", error);
      }
    },

    async search(vector, options) {
      const { limit = 10, scoreThreshold } = options;
      try {
        const results = await client.search(name, {
          filter: buildFilter(options),
          limit,
          score_threshold: scoreThreshold,
          vector: sparse ? { name: "dense", vector } : vector,
          with_payload: true,
        });
        return decodeHits(results, "search");
      } catch (error) {
        return fail("search", error);
      }
    },

    async hybrid(query, options) {
      if (!sparse) {
        return fail(
          "hybrid",
          new Error("Collection has no sparse vector; use search()")
        );
      }
      const { limit = 5 } = options;
      try {
        const results = await client.query(name, {
          filter: buildFilter(options),
          limit,
          prefetch: [
            { query: query.vector, using: "dense", limit },
            {
              query: {
                model: "qdrant/bm25",
                text: query.text,
              } as unknown as number[],
              using: "bm25",
              limit,
            },
          ],
          query: { fusion: "rrf" as const },
          with_payload: true,
        });
        return decodeHits(
          results.points.map((point) => ({
            ...point,
            score: point.score ?? 0,
          })),
          "hybrid"
        );
      } catch (error) {
        return fail("hybrid", error);
      }
    },

    async scroll(options) {
      const { limit = 50 } = options;
      try {
        const results = await client.scroll(name, {
          filter: buildFilter(options),
          limit,
          with_payload: true,
        });
        return results.points.flatMap((point) => {
          const payload = point.payload as unknown as TPayload | null;
          return payload ? [payload] : [];
        });
      } catch (error) {
        return fail("scroll", error);
      }
    },
  };
};
