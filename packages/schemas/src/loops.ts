import { z } from "zod";

import type { ActionKind } from "./signals";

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
  /** Its state when the run read it. */
  stateBefore: concernStateSchema,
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

/** What shows that a loop is resolved. See Witness in CONTEXT.md. */
export const loopWitnessSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("customer_confirmed"), messageId: z.string() }),
  z.object({
    /** When it finished. Reopened and closed again, it may have ended otherwise. */
    closedAt: z.string().nullable(),
    externalKey: z.string(),
    kind: z.literal("entity_settled"),
  }),
  z.object({ kind: z.literal("team_stated"), messageId: z.string() }),
]);
export type LoopWitness = z.infer<typeof loopWitnessSchema>;

/** Whether it is enough to resolve a loop without a person. */
export const isConclusiveWitness = (
  witness: LoopWitness | null | undefined
): boolean => Boolean(witness) && witness?.kind !== "team_stated";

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
      /** Left out when nothing the Agent pointed to shows it. */
      witness: loopWitnessSchema.optional(),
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
  z.object({
    kind: z.literal("set_resolution"),
    value: loopResolutionSchema,
    witness: loopWitnessSchema.optional(),
  }),
  z.object({ kind: z.literal("set_blocker"), value: loopBlockerSchema }),
  z.object({
    kind: z.literal("add_label"),
    label: z.object({ id: z.string(), name: z.string() }),
  }),
  z.object({
    kind: z.literal("remove_label"),
    label: z.object({ id: z.string(), name: z.string() }),
  }),
  z.object({ concernId: z.string(), kind: z.literal("mark_owed") }),
]);
export type LoopChange = z.infer<typeof loopChangeSchema>;

/** The thing a change is about. Each label and each concern is its own. */
export const loopChangeTarget = (change: LoopChange): string => {
  switch (change.kind) {
    case "add_label":
    case "remove_label": {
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

export const isSameLoopChange = (a: LoopChange, b: LoopChange): boolean =>
  a.kind === b.kind &&
  loopChangeTarget(a) === loopChangeTarget(b) &&
  ("value" in a && "value" in b ? a.value === b.value : true);

/**
 * Whether proposing this again goes against a rejection. The Agent words a
 * title differently every time, so any rejected title counts.
 */
export const isRejectedLoopChange = (
  rejected: LoopChange,
  change: LoopChange
): boolean =>
  isSameLoopChange(rejected, change) ||
  (rejected.kind === "set_title" && change.kind === "set_title");

/**
 * The autonomy setting that covers a change. Null when it always runs, because
 * it only changes what the Agent tracks, never what anyone is told.
 *
 * That includes reopening a loop for a customer: left resolved, it closes on the
 * team's next reply and the customer is forgotten.
 */
export const autonomyKindOf = (
  change: LoopChange,
  { isForCustomer }: { isForCustomer: boolean }
): ActionKind | null => {
  switch (change.kind) {
    case "add_label":
    case "remove_label": {
      return "apply_label";
    }
    case "mark_owed":
    case "set_blocker": {
      return null;
    }
    case "set_resolution": {
      // Withdrawn is a fact: the action gate checks every concern.
      return change.value === "withdrawn" ||
        (change.value === "unresolved" && isForCustomer)
        ? null
        : change.kind;
    }
    default: {
      return change.kind;
    }
  }
};

/** Whether a customer wrote about something they still need. */
export const hasCustomerFollowedUp = (
  events: readonly LoopEvent[],
  concerns: readonly { id: string; state: string }[]
): boolean =>
  events.some(
    ({ concernId, kind }) =>
      kind !== "concern_current" &&
      concerns.some(
        ({ id, state }) => id === concernId && state !== "withdrawn"
      )
  );

/**
 * Only a waiting action can change. A rejected one is kept as evidence, and a
 * dropped one failed an action gate, so nobody is ever shown it.
 */
export const loopActionStatusSchema = z.enum([
  "waiting",
  "executed",
  "dropped",
  "withdrawn",
  "rejected",
]);
export type LoopActionStatus = z.infer<typeof loopActionStatusSchema>;

/**
 * What a loop run's propose block did about an action. Waiting actions it agreed
 * with are not listed: they stay exactly as they were.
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
     * `kept`: the snapshot disagreed with it, or with what it had set on the
     * loop, without evidence to change it.
     * `still_rejected`: the snapshot asked for it again, without new evidence.
     */
    outcome: z.enum(["kept", "still_rejected", "withdrawn"]),
    reason: z.string(),
  }),
]);
export type LoopActionOutcome = z.infer<typeof loopActionOutcomeSchema>;

/** What a loop run's execute block did with an action that was waiting. */
export interface LoopActionExecution {
  actionId: string;
  change: LoopChange;
  outcome: Exclude<LoopActionStatus, "rejected">;
  reason: string;
}
