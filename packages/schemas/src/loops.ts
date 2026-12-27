import { z } from "zod";

export const loopResolutionSchema = z.enum([
  "unresolved",
  "answered",
  "delivered",
  "declined",
  "withdrawn",
  "went_quiet",
]);
export type LoopResolution = z.infer<typeof loopResolutionSchema>;

/** Who has to move next on an unresolved loop. */
export const loopBlockerSchema = z.enum(["us", "engineering", "customer"]);
export type LoopBlocker = z.infer<typeof loopBlockerSchema>;

export const loopPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);
export type LoopPriority = z.infer<typeof loopPrioritySchema>;

export const concernStateSchema = z.enum(["owed", "current", "withdrawn"]);
export type ConcernState = z.infer<typeof concernStateSchema>;

interface ConcernOfThread {
  thread?: { deletedAt?: unknown } | null;
}

/**
 * The concerns that count. While a thread is deleted its concerns are ignored,
 * as if they were not in the loop; restoring it brings them back.
 */
export const withoutDeletedThreads = <C extends ConcernOfThread>(
  concerns: readonly C[]
): C[] => concerns.filter(({ thread }) => !thread?.deletedAt);

interface LoopState {
  concerns: readonly (ConcernOfThread & { state: string })[];
  resolution: string;
}

/**
 * A loop is open while it is unresolved or anyone in it is owed. Always
 * computed: storing it would let it drift from the facts it depends on.
 */
export const isLoopOpen = ({ concerns, resolution }: LoopState): boolean => {
  const counted = withoutDeletedThreads(concerns);
  return (
    counted.length > 0 &&
    (resolution === "unresolved" ||
      counted.some(({ state }) => state === "owed"))
  );
};

/**
 * A thread is open while any loop it raised a concern in is open. One without
 * concerns waits on nothing, so it is closed.
 */
export const isThreadOpen = (thread: {
  concerns: readonly { loop: LoopState | null }[];
}): boolean => thread.concerns.some(({ loop }) => loop && isLoopOpen(loop));

/**
 * Whether other concerns may join a loop. One that is only about a single
 * customer's account settles nothing for anyone else.
 */
export const isLoopShareable = (
  concerns: readonly { accountSpecific: boolean }[]
): boolean => concerns.some((concern) => !concern.accountSpecific);

/** What one run of the thread pipeline changed about a concern it knew. */
export const concernChangeSchema = z.object({
  accountSpecific: z.boolean(),
  concernId: z.string(),
  /** New customer messages about it, even when they leave it as it was. */
  followUpMessageIds: z.array(z.string()),
  gist: z.string().min(1),
  reason: z.string(),
  /** New team messages about it, even when they leave it as it was. */
  replyMessageIds: z.array(z.string()),
  state: concernStateSchema,
});
export type ConcernChange = z.infer<typeof concernChangeSchema>;

/** Where one run put a new concern, and what it compared it with. */
export const concernPlacementSchema = z.object({
  /** Only settles for this customer, so its loop is never shared. */
  accountSpecific: z.boolean(),
  /** The loops the Agent chose from, best match first. */
  candidates: z.array(
    z.object({ isOpen: z.boolean(), loopId: z.string(), title: z.string() })
  ),
  concernId: z.string(),
  gist: z.string().min(1),
  loop: z.discriminatedUnion("kind", [
    z.object({ id: z.string(), kind: z.literal("joined") }),
    z.object({
      id: z.string(),
      kind: z.literal("opened"),
      /** Closed loop about the same thing, when there is one. */
      regressionOfLoopId: z.string().nullable(),
      title: z.string().min(1),
    }),
  ]),
  reason: z.string(),
  state: concernStateSchema,
});
export type ConcernPlacement = z.infer<typeof concernPlacementSchema>;

/** Something that starts a run of the loop pipeline. See Trigger in CONTEXT.md. */
export interface LoopEvent {
  concernId: string;
  kind: "concern_attached" | "concern_current" | "follow_up";
  /** The new messages it comes from. */
  messageIds: string[];
}

const relatedEntitySchema = z.object({
  externalKey: z.string(),
  title: z.string(),
  url: z.string(),
});

/**
 * What one loop run believes about its loop, each judgment with its reason. It
 * is recorded for debugging only: the loop's real state is on the loop and its
 * concerns, and a snapshot never changes it. See Loop pipeline in CONTEXT.md.
 */
export const loopSnapshotSchema = z.object({
  /** What the Agent was shown besides the loop itself. */
  evidence: z.object({
    linkedWork: z.array(
      relatedEntitySchema.extend({
        /** How finished work ended, when its provider could tell. */
        outcome: z.string().nullable(),
        /** The issue its provider says it is a duplicate of. */
        replacedBy: z
          .object({ outcome: z.string(), state: z.string(), title: z.string() })
          .nullable(),
        state: z.string(),
      })
    ),
    relatedDocs: z.array(z.object({ title: z.string(), url: z.string() })),
    relatedIssues: z.array(relatedEntitySchema.extend({ state: z.string() })),
    relatedPullRequests: z.array(relatedEntitySchema),
  }),
  labels: z.object({
    reason: z.string(),
    value: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
  owed: z.array(
    z.object({
      concernId: z.string(),
      /** Why the Agent thinks it became owed. Null when it already was. */
      reason: z.string().nullable(),
    })
  ),
  priority: z.object({ reason: z.string(), value: loopPrioritySchema }),
  resolution: z.discriminatedUnion("value", [
    z.object({
      blocker: z.object({ reason: z.string(), value: loopBlockerSchema }),
      reason: z.string(),
      value: z.literal("unresolved"),
    }),
    z.object({
      reason: z.string(),
      value: loopResolutionSchema.exclude(["unresolved"]),
    }),
  ]),
  title: z.object({ reason: z.string(), value: z.string().min(1) }),
});
export type LoopSnapshot = z.infer<typeof loopSnapshotSchema>;

/**
 * What an action would change on its loop. See Action in CONTEXT.md. A loop has
 * at most one waiting action per thing it would change (`loopChangeTarget`).
 */
export const loopChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("set_title"), value: z.string().min(1) }),
  z.object({ kind: z.literal("set_priority"), value: loopPrioritySchema }),
  z.object({ kind: z.literal("set_resolution"), value: loopResolutionSchema }),
  z.object({ kind: z.literal("set_blocker"), value: loopBlockerSchema }),
  z.object({
    kind: z.literal("add_label"),
    label: z.object({ id: z.string(), name: z.string() }),
  }),
  z.object({ concernId: z.string(), kind: z.literal("mark_owed") }),
]);
export type LoopChange = z.infer<typeof loopChangeSchema>;

/** The thing a change is about. Each label and each concern is its own. */
export const loopChangeTarget = (change: LoopChange): string => {
  switch (change.kind) {
    case "add_label": {
      return `label:${change.label.id}`;
    }
    case "mark_owed": {
      return `owed:${change.concernId}`;
    }
    default: {
      return change.kind;
    }
  }
};

/** Only a waiting action can change. A rejected one is kept as evidence. */
export const loopActionStatusSchema = z.enum([
  "waiting",
  "withdrawn",
  "rejected",
]);
export type LoopActionStatus = z.infer<typeof loopActionStatusSchema>;

/**
 * What one loop run did about an action. Waiting actions it agreed with are not
 * listed: they stay exactly as they were.
 */
export const loopActionOutcomeSchema = z.discriminatedUnion("outcome", [
  z.object({
    actionId: z.string(),
    change: loopChangeSchema,
    /** Waits until this one is executed, and goes if it is rejected. */
    dependsOnActionId: z.string().nullable(),
    outcome: z.enum(["proposed", "updated"]),
    reason: z.string(),
  }),
  z.object({
    actionId: z.string(),
    change: loopChangeSchema,
    /**
     * `kept`: the snapshot disagreed with it, without evidence to change it.
     * `still_rejected`: the snapshot asked for it again, without new evidence.
     */
    outcome: z.enum(["kept", "still_rejected", "withdrawn"]),
    reason: z.string(),
  }),
]);
export type LoopActionOutcome = z.infer<typeof loopActionOutcomeSchema>;
