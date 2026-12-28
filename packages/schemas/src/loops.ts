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

/** What a customer's message can mean for a concern. */
export const customerUpdateTypeSchema = z.enum([
  "customer_reported",
  "customer_added_details",
  "customer_said_not_fixed",
  "customer_asked_for_update",
  "customer_confirmed_fixed",
  "customer_withdrew",
]);

/** What one message did to a concern. It becomes a line of the loop's history. */
export const concernUpdateSchema = z.object({
  messageId: z.string(),
  /** Reads after the author's name: "reported that CSV exports time out". */
  text: z.string().min(1),
  type: z.enum([...customerUpdateTypeSchema.options, "team_replied"]),
});
export type ConcernUpdate = z.infer<typeof concernUpdateSchema>;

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
  updates: z.array(concernUpdateSchema),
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
  updates: z.array(concernUpdateSchema),
});
export type ConcernPlacement = z.infer<typeof concernPlacementSchema>;

/** Messages did something to a concern. */
export interface ConcernEvent {
  concernId: string;
  kind: "concern_attached" | "concern_current" | "follow_up";
  /** The new messages it comes from. */
  messageIds: string[];
}

/** A person decided about something the Agent suggested. */
export interface HumanDecisionEvent {
  change: LoopChange;
  decision: "approved" | "rejected" | "undone";
  kind: "human_decision";
}

/** Something that starts a run of the loop pipeline. See Trigger in CONTEXT.md. */
export type LoopEvent = ConcernEvent | HumanDecisionEvent;

export const isConcernEvent = (event: LoopEvent): event is ConcernEvent =>
  event.kind !== "human_decision";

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
 * It says `to` because Live-State replaces an object inside a JSON column with
 * its `value`, when it has a key of that name.
 */
export const loopChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("set_title"), to: z.string().min(1) }),
  z.object({ kind: z.literal("set_priority"), to: loopPrioritySchema }),
  z.object({
    kind: z.literal("set_resolution"),
    to: loopResolutionSchema,
    witness: loopWitnessSchema.optional(),
  }),
  z.object({ kind: z.literal("set_blocker"), to: loopBlockerSchema }),
  z.object({
    kind: z.literal("add_label"),
    label: z.object({ id: z.string(), name: z.string() }),
  }),
  z.object({
    kind: z.literal("remove_label"),
    label: z.object({ id: z.string(), name: z.string() }),
  }),
  z.object({ concernId: z.string(), kind: z.literal("mark_owed") }),
  z.object({
    concernId: z.string(),
    /** Markdown. */
    draft: z.string().min(1),
    kind: z.literal("reply"),
    /** What the draft doesn't answer. Null when it answers everything. */
    missing: z.string().nullable(),
    /** The docs pages behind it. Without any it never sends by itself. */
    sources: z.array(z.object({ title: z.string(), url: z.string() })),
  }),
]);
export type LoopChange = z.infer<typeof loopChangeSchema>;
/** A message to a customer, instead of a change to what the loop says. */
export type LoopReply = Extract<LoopChange, { kind: "reply" }>;
export type LoopRecordChange = Exclude<LoopChange, LoopReply>;

/** How long a person can still stop a reply they sent. */
export const UNDO_SEND_MS = 5000;

export const isLoopReply = (change: LoopChange): change is LoopReply =>
  change.kind === "reply";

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
    case "reply": {
      return `reply:${change.concernId}`;
    }
    default: {
      return change.kind;
    }
  }
};

/** Two replies to one concern count as the same, however they are worded. */
export const isSameLoopChange = (a: LoopChange, b: LoopChange): boolean =>
  a.kind === b.kind &&
  loopChangeTarget(a) === loopChangeTarget(b) &&
  ("to" in a && "to" in b ? a.to === b.to : true);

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
 */
export const autonomyKindOf = (change: LoopChange): ActionKind | null => {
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
      // Withdrawn is a fact: the action gate checks every concern. And a loop
      // that is wrongly left resolved closes on the team's next reply, which
      // forgets the customers it still fails for.
      return change.to === "withdrawn" || change.to === "unresolved"
        ? null
        : change.kind;
    }
    default: {
      return change.kind;
    }
  }
};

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

/**
 * How a loop run chose its next steps: what the docs answer, and what it decided
 * to do about each concern. Recorded to see why it did or didn't act.
 */
export const loopNextStepsSchema = z.object({
  answers: z.array(
    z.object({
      concernId: z.string(),
      coverage: z.enum(["all", "part", "none"]),
      /** What the docs don't answer. Null when they answer everything. */
      missing: z.string().nullable(),
      reason: z.string(),
    })
  ),
  /** Empty when there was nothing to choose from. */
  decisions: z.array(
    z.object({
      /**
       * `keep`: the draft that waits stays as it is. `none`: no reply, and a draft
       * that waits is withdrawn.
       */
      choice: z.enum(["reply", "keep", "none"]),
      concernId: z.string(),
      reason: z.string(),
    })
  ),
});
export type LoopNextSteps = z.infer<typeof loopNextStepsSchema>;

/** What a change replaced, so that Undo can put it back. */
export interface LoopBefore {
  blocker?: LoopBlocker | null;
  /** By concern id. */
  concerns?: Record<string, ConcernState>;
  /** By label id: whether the loop had it. */
  labels?: Record<string, boolean>;
  priority?: LoopPriority | null;
  resolution?: LoopResolution;
  title?: string;
}

/** What a loop run's execute block did with an action that was waiting. */
export interface LoopActionExecution {
  actionId: string;
  before: LoopBefore;
  change: LoopChange;
  outcome: Exclude<LoopActionStatus, "rejected">;
  reason: string;
}

/** The one thing a loop asks of its owner. */
export type LoopAsk =
  /** Drafts that wait, one or several. */
  | { actionIds: string[]; kind: "send_replies" }
  /** A change to the loop that waits. */
  | { actionId: string; kind: "decide" }
  /** The Agent has nothing to propose, so the owner has to write. */
  | { concernIds: string[]; kind: "write_reply" };

export interface AskedLoop {
  actions: readonly {
    change: LoopChange;
    dependsOnActionId: string | null;
    id: string;
    sendAt: unknown;
    status: string;
  }[];
  blocker: string | null;
  concerns: readonly (ConcernOfThread & { id: string; state: string })[];
  /** Since when a run is due that may still propose something. */
  pendingSince: Date | string | null;
  resolution: string;
}

/** Runs take seconds. One that keeps failing must not hide a customer. */
export const LATE_RUN_MS = 10 * 60_000;

/** The smaller changes to a loop. Whoever waits for a reply comes before them. */
const DETAILS: LoopChange["kind"][] = [
  "set_title",
  "add_label",
  "remove_label",
  "set_priority",
];

/**
 * What the loop asks of its owner, or null when it needs nothing. Computed
 * from what waits, so the question and its button can't disagree. What depends
 * on another action, and the Agent's own bookkeeping, is never the question.
 */
export const loopAsk = (
  { actions, blocker, concerns, pendingSince, resolution }: AskedLoop,
  now = new Date()
): LoopAsk | null => {
  const counted = withoutDeletedThreads(concerns);
  const waiting = actions.filter(
    ({ dependsOnActionId, sendAt, status }) =>
      status === "waiting" && !sendAt && !dependsOnActionId
  );
  const replies = waiting.filter(
    ({ change }) =>
      isLoopReply(change) && counted.some(({ id }) => id === change.concernId)
  );
  if (replies.length > 0) {
    return { actionIds: replies.map(({ id }) => id), kind: "send_replies" };
  }

  const decide = (kinds: LoopChange["kind"][]): LoopAsk | null => {
    for (const kind of kinds) {
      const action = waiting.find(({ change }) => change.kind === kind);
      if (action) {
        return { actionId: action.id, kind: "decide" };
      }
    }
    return null;
  };
  const resolve = decide(["set_resolution"]);
  if (resolve) {
    return resolve;
  }

  const beingAnswered = new Set(
    actions.flatMap(({ change, sendAt, status }) =>
      status === "waiting" && sendAt && isLoopReply(change)
        ? change.concernId
        : []
    )
  );
  const owed = counted.filter(({ state }) => state === "owed");
  const isOnUs = resolution === "unresolved" && blocker === "us";
  const toAnswer = (
    owed.length > 0 || !isOnUs
      ? owed
      : counted.filter(({ state }) => state !== "withdrawn")
  ).filter(({ id }) => !beingAnswered.has(id));
  const mayStillPropose =
    pendingSince !== null &&
    now.getTime() - new Date(pendingSince).getTime() < LATE_RUN_MS;
  if (toAnswer.length > 0 && !mayStillPropose) {
    return { concernIds: toAnswer.map(({ id }) => id), kind: "write_reply" };
  }
  return decide(DETAILS);
};

/**
 * Tells questions apart. What the Agent wrote for one must never be shown with
 * another, also when a suggestion or a draft changed and kept its id.
 */
export const loopAskKey = (
  ask: LoopAsk,
  actions: AskedLoop["actions"]
): string => {
  switch (ask.kind) {
    case "send_replies": {
      const drafts = [...ask.actionIds].sort().map((actionId) => {
        const change = actions.find(({ id }) => id === actionId)?.change;
        return change && isLoopReply(change)
          ? [actionId, change.draft, change.missing]
          : [actionId];
      });
      return `${ask.kind}:${JSON.stringify(drafts)}`;
    }
    case "write_reply": {
      return `${ask.kind}:${[...ask.concernIds].sort().join(",")}`;
    }
    case "decide": {
      const change = actions.find(({ id }) => id === ask.actionId)?.change;
      const value = change && "to" in change ? change.to : "";
      return `${ask.kind}:${ask.actionId}:${change?.kind}:${value}`;
    }
    default: {
      return ask satisfies never;
    }
  }
};

/**
 * What the Agent wrote about a loop that needs its owner. The text can hold
 * mentions, `@{person:<author id>|Priya}`, and times that are worded when they
 * are shown, `@{since:<ISO date>}`.
 */
export const loopCardSchema = z.object({
  /** The question it is about (`loopAskKey`). */
  askKey: z.string(),
  /** Who waits and what is at stake. */
  lead: z.string().min(1),
  /** The question that the main button answers. */
  ask: z.string().min(1),
  /** What is true now, for whoever has just read the history. */
  now: z.string().min(1),
  /** The question as an instruction. */
  move: z.string().min(1),
});
export type LoopCard = z.infer<typeof loopCardSchema>;
