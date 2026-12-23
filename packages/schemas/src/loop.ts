import { z } from "zod";

/**
 * Stored vocabulary of the loop model (ADR 0026, CONTEXT.md "Loop" and
 * "Concern"). The schemas describe stored facts. Open/closed, a thread's
 * loops, who is responsible and whose name a message goes out under are
 * derived by the functions at the bottom of this file.
 */

/** How the thing was resolved, or `unresolved` while it isn't. */
export const loopResolutionSchema = z.enum([
  "unresolved",
  "answered",
  "delivered",
  "declined",
  /** Every concern in the loop was withdrawn. */
  "withdrawn",
  /** We waited on the customer and they never came back; nothing is owed. */
  "went_quiet",
]);
export type LoopResolution = z.infer<typeof loopResolutionSchema>;

/**
 * Who has to move next. Meaningful only while the loop is open; a closed loop
 * keeps its last blocker and code ignores it.
 */
export const loopBlockerSchema = z.enum(["us", "engineering", "customer"]);
export type LoopBlocker = z.infer<typeof loopBlockerSchema>;

/**
 * A concern is owed (due something from us), current (its thread knows where
 * things stand) or withdrawn (the customer no longer needs it; never owed
 * again, never keeps the loop open).
 */
export const concernStateSchema = z.enum(["owed", "current", "withdrawn"]);
export type ConcernState = z.infer<typeof concernStateSchema>;

/**
 * The event a snoozed loop waits for. A customer writing always wakes a loop,
 * so it is never a chosen event. FRO-244 extends this union.
 */
export const loopSnoozeEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("linked_work_changed"),
    externalEntityId: z.string(),
  }),
]);
export type LoopSnoozeEvent = z.infer<typeof loopSnoozeEventSchema>;

/**
 * Snoozing only hides a loop from the feed; it keeps running. It comes back
 * at `until`, on `event`, or when a customer writes, whichever comes first.
 * `until` is an ISO timestamp (json columns don't round-trip `Date`).
 */
export const loopSnoozeSchema = z
  .object({
    until: z.iso.datetime().nullable(),
    event: loopSnoozeEventSchema.nullable(),
  })
  .refine((snooze) => snooze.until !== null || snooze.event !== null, {
    message: "A snooze needs a time or an event to come back on",
  });
export type LoopSnooze = z.infer<typeof loopSnoozeSchema>;

/** Who made a history entry happen. The Agent has no identity of its own. */
export const historyActorSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user"), userId: z.string() }),
  /** A customer (or anyone FrontDesk can't place) writing in a thread. */
  z.object({ kind: z.literal("author"), authorId: z.string() }),
  z.object({ kind: z.literal("agent") }),
  /** An external system, e.g. a PR merging on GitHub. */
  z.object({ kind: z.literal("provider"), provider: z.string() }),
]);
export type HistoryActor = z.infer<typeof historyActorSchema>;

/** The loop properties a `property_changed` entry can record. */
export const loopPropertySchema = z.enum([
  "title",
  "priority",
  "resolution",
  "blocker",
  "snooze",
  "labels",
]);
export type LoopProperty = z.infer<typeof loopPropertySchema>;

/**
 * What happened, as structured data. `kind` on the row mirrors `payload.kind`
 * so entries can be filtered without reading json. Later issues add kinds
 * (merges and splits in FRO-241, actions in FRO-282).
 */
export const historyPayloadSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("loop_created") }),
  z.object({
    kind: z.literal("concern_attached"),
    concernId: z.string(),
    threadId: z.string(),
  }),
  z.object({
    kind: z.literal("concern_state_changed"),
    concernId: z.string(),
    from: concernStateSchema,
    to: concernStateSchema,
  }),
  z.object({
    kind: z.literal("link_added"),
    externalEntityId: z.string(),
  }),
  z.object({
    kind: z.literal("property_changed"),
    property: loopPropertySchema,
    from: z.json(),
    to: z.json(),
  }),
  z.object({
    kind: z.literal("owner_changed"),
    fromUserId: z.string().nullable(),
    toUserId: z.string().nullable(),
  }),
]);
export type HistoryPayload = z.infer<typeof historyPayloadSchema>;
export type HistoryKind = HistoryPayload["kind"];

/*
 * Derived, never stored. Shared because the API, the worker and the feed must
 * give the same answer; separate copies would drift.
 */

interface LoopFacts {
  resolution: LoopResolution;
}
interface ConcernFacts {
  state: ConcernState;
}

/**
 * A loop is open while it is unresolved or any concern is owed, and closed
 * when it is resolved and everyone is current. A withdrawn concern never
 * keeps it open.
 */
export const isLoopOpen = (
  loop: LoopFacts,
  concerns: readonly ConcernFacts[]
): boolean =>
  loop.resolution === "unresolved" ||
  concerns.some((concern) => concern.state === "owed");

/** The loops a thread is in: the loops its concerns are attached to. */
export const loopIdsForThread = (
  concerns: readonly { loopId: string }[]
): string[] => [...new Set(concerns.map((concern) => concern.loopId))];

/**
 * A thread awaits placement while the thread pipeline hasn't found a concern
 * on it yet. FRO-280 keeps that window short.
 */
export const isAwaitingPlacement = (
  threadConcerns: readonly unknown[]
): boolean => threadConcerns.length === 0;

/**
 * Who is responsible for telling a concern's thread. A workspace-wide rule,
 * not a stored fact, so it can change without migrating data. Today: the loop
 * owner, for every thread in the loop. Null when the loop has no owner yet.
 */
export const responsibleFor = (
  loop: { ownerId: string | null },
  _concern: { threadId: string }
): string | null => loop.ownerId;

/**
 * Whose name a message to a concern's thread goes out under. The Agent has no
 * identity of its own. Today: the person responsible for that thread. Null
 * means no one can send it on their own, so it waits for a human.
 */
export const senderFor = (
  loop: { ownerId: string | null },
  concern: { threadId: string }
): string | null => responsibleFor(loop, concern);
