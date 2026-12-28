import {
  isConcernEvent,
  isLoopReply,
  isRejectedLoopChange,
  isSameLoopChange,
  loopChangeTarget,
} from "@workspace/schemas/loops";
import type {
  LoopActionOutcome,
  LoopEvent,
  LoopRecordChange,
  LoopSnapshot,
} from "@workspace/schemas/loops";

import type { Loop as FullLoop } from "./describe-loop";
import { judgeChanges } from "./judge-changes";
import type { Conflict, Verdict } from "./judge-changes";
import type { LinkedWork } from "./linked-work";

type Action = FullLoop["actions"][number] & { change: LoopRecordChange };
/** Replies, and closing the loop with them, are left to `proposeNextSteps`. */
type Loop = Omit<FullLoop, "actions"> & { actions: Action[] };
/** A change the snapshot asks for. */
interface Wanted {
  change: LoopRecordChange;
  reason: string;
}

const RESOLUTION = "set_resolution";
const BLOCKER = "set_blocker";

/** What a person decided is no evidence for changing anything else. */
const NOTHING_NEW: Verdict = {
  isChanged: false,
  reason: "Nothing new was said since.",
};

/** A fact about the concerns, so there is nothing to judge about it. */
const isWithdrawal = (change: LoopRecordChange | undefined): boolean =>
  change?.kind === RESOLUTION && change.to === "withdrawn";

const hasLabel = (loop: Loop, { id }: { id: string }): boolean =>
  loop.labels.some((label) => label.id === id);

/** Everything in the snapshot that the loop doesn't say yet. */
const wantedChanges = (
  loop: Loop,
  { labels, owed, priority, resolution, title }: LoopSnapshot
): Wanted[] => {
  const wanted: Wanted[] = [
    ...labels.value
      .filter((label) => !hasLabel(loop, label))
      .map((label) => ({
        change: { kind: "add_label" as const, label },
        reason: labels.reason,
      })),
    ...loop.labels
      .filter((label) => !labels.value.some(({ id }) => id === label.id))
      .map((label) => ({
        change: { kind: "remove_label" as const, label },
        reason: labels.reason,
      })),
    // Without a reason it already was owed.
    ...owed.flatMap(({ concernId, reason }) =>
      reason === null
        ? []
        : [{ change: { concernId, kind: "mark_owed" as const }, reason }]
    ),
  ];
  if (priority.value !== loop.priority) {
    wanted.push({
      change: { kind: "set_priority", to: priority.value },
      reason: priority.reason,
    });
  }
  if (title.value !== loop.title) {
    wanted.push({
      change: { kind: "set_title", to: title.value },
      reason: title.reason,
    });
  }
  if (resolution.value !== loop.resolution) {
    wanted.push({
      change: {
        kind: RESOLUTION,
        to: resolution.value,
        ...("witness" in resolution && { witness: resolution.witness }),
      },
      reason: resolution.reason,
    });
  }
  if (
    resolution.value === "unresolved" &&
    resolution.blocker.value !== loop.blocker
  ) {
    wanted.push({
      change: { kind: BLOCKER, to: resolution.blocker.value },
      reason: resolution.blocker.reason,
    });
  }
  return wanted;
};

const customerOf = (
  loop: Pick<Loop, "concerns" | "threads">,
  concernId: string
): string => {
  const concern = loop.concerns.find(({ id }) => id === concernId);
  const thread = loop.threads.find(({ id }) => id === concern?.threadId);
  const name = thread?.messages.find(({ from }) => from === "customer");
  return `${name?.authorName ?? "the customer"} (${concern?.gist ?? ""})`;
};

const inWords = (
  change: LoopRecordChange,
  loop: Pick<Loop, "concerns" | "threads">
): string => {
  switch (change.kind) {
    case "set_title": {
      return `Change the title to ${JSON.stringify(change.to)}`;
    }
    case "set_priority": {
      return `Set the priority to ${change.to}`;
    }
    case "set_resolution": {
      return `Set the resolution to ${change.to}`;
    }
    case "set_blocker": {
      return `Say that the loop waits on: ${change.to}`;
    }
    case "add_label": {
      return `Add the label ${JSON.stringify(change.label.name)}`;
    }
    case "remove_label": {
      return `Leave out the label ${JSON.stringify(change.label.name)}`;
    }
    default: {
      return `Record that we owe an update to ${customerOf(loop, change.concernId)}`;
    }
  }
};

/** The last rejection a change runs into. */
const rejectionOf = (
  loop: Loop,
  change: LoopRecordChange
): Action | undefined =>
  loop.actions.findLast(
    (action) =>
      action.status === "rejected" &&
      isRejectedLoopChange(action.change, change)
  );

/** What the loop says now where this change would change it. */
const recordedChange = (
  loop: Loop,
  change: LoopRecordChange
): LoopRecordChange | null => {
  switch (change.kind) {
    case "set_title": {
      return { kind: "set_title", to: loop.title };
    }
    case "set_priority": {
      return loop.priority && { kind: "set_priority", to: loop.priority };
    }
    case "set_blocker": {
      return loop.blocker && { kind: "set_blocker", to: loop.blocker };
    }
    case "set_resolution": {
      return { kind: "set_resolution", to: loop.resolution };
    }
    case "add_label": {
      return { kind: "remove_label", label: change.label };
    }
    case "remove_label": {
      return { kind: "add_label", label: change.label };
    }
    default: {
      // Being owed is news every time, and a reply ends it.
      return null;
    }
  }
};

/**
 * What a change would undo: what the loop says now, with the action that set it
 * if there was one. Null when nobody has judged it yet.
 */
const recordOf = (
  loop: Loop,
  change: LoopRecordChange
): { action?: Action; change: LoopRecordChange } | null => {
  const recorded = recordedChange(loop, change);
  if (!recorded) {
    return null;
  }
  const action = loop.actions.findLast(
    ({ change: executed, status }) =>
      status === "executed" && isSameLoopChange(executed, recorded)
  );
  // How every loop starts.
  const isDefault =
    recorded.kind === "remove_label" ||
    (recorded.kind === "set_resolution" && recorded.to === "unresolved");
  return isDefault && !action ? null : { action, change: recorded };
};

/** What a model has to judge about a change, if anything stands in its way. */
const conflictOf = (
  { change, reason }: Wanted,
  loop: Loop
): Omit<Conflict, "target"> | null => {
  const rejected = rejectionOf(loop, change);
  if (isWithdrawal(change) && !rejected) {
    return null;
  }
  const belief = inWords(change, loop);
  if (rejected) {
    return {
      belief,
      beliefReason: reason,
      proposal: inWords(rejected.change, loop),
      proposalReason: rejected.reason,
      since: rejected.updatedAt,
      status: "rejected",
    };
  }
  const record = recordOf(loop, change);
  return (
    record && {
      belief,
      beliefReason: reason,
      proposal: inWords(record.change, loop),
      proposalReason: record.action?.reason ?? null,
      since: record.action?.updatedAt ?? null,
      status: "recorded",
    }
  );
};

/**
 * Whether anything happened since a person said no. A run can still have to read
 * what was there before that, which is no cause to go against them.
 */
const hasNewsSince = (
  since: string | null,
  { linkedWork, loop }: { linkedWork: LinkedWork[]; loop: Loop }
): boolean =>
  since === null ||
  [
    ...loop.threads.flatMap(({ messages }) =>
      messages.map(({ sentAt }) => sentAt)
    ),
    ...linkedWork.map(({ closedAt }) => closedAt),
  ].some((at) => at !== null && Date.parse(at) > Date.parse(since));

/**
 * The half of the propose block that keeps what the loop says right: turns what
 * the run believes into actions, which run or are dropped right after it. The
 * snapshot judges the loop fresh every time, so it can differ from what the loop
 * says for no reason. Where nothing stands in the way, this decides by itself.
 * Where it goes against what the loop already says, or what a person rejected or
 * undid, a model says whether there is cause. It never comes up with a third
 * value.
 *
 * The resolution is settled first. When the snapshot's own resolution does not
 * stand, what it says about the blocker and about who is owed doesn't either.
 */
export const proposeActions = async ({
  events,
  linkedWork,
  loop: fullLoop,
  runId,
  snapshot,
}: {
  events: LoopEvent[];
  linkedWork: LinkedWork[];
  loop: FullLoop;
  runId: string;
  snapshot: LoopSnapshot;
}): Promise<LoopActionOutcome[]> => {
  const loop: Loop = {
    ...fullLoop,
    actions: fullLoop.actions.flatMap(({ change, ...action }) =>
      isLoopReply(change) || action.status === "waiting"
        ? []
        : [{ ...action, change }]
    ),
  };
  const wanted = wantedChanges(loop, snapshot);
  const conflicts = wanted.flatMap((want) => {
    const conflict = conflictOf(want, loop);
    return conflict
      ? [{ ...conflict, target: loopChangeTarget(want.change) }]
      : [];
  });
  const isDecided = (conflict: Conflict): boolean =>
    !events.some(isConcernEvent) ||
    (conflict.status === "rejected" &&
      !hasNewsSince(conflict.since, { linkedWork, loop }));
  const verdicts = new Map([
    ...conflicts
      .filter(isDecided)
      .map(({ target }) => [target, NOTHING_NEW] as const),
    ...(await judgeChanges(
      conflicts.filter((conflict) => !isDecided(conflict)),
      { events, linkedWork, loop: fullLoop }
    )),
  ]);

  const outcomes: LoopActionOutcome[] = [];
  let proposed = 0;
  /** Returns the id of the action, or null when there is no cause for it. */
  const propose = (
    want: Wanted | undefined,
    dependsOnActionIds: string[]
  ): string | null => {
    if (!want) {
      return null;
    }
    const { change, reason } = want;
    const verdict = verdicts.get(loopChangeTarget(change));
    if (verdict && !verdict.isChanged) {
      const rejected = rejectionOf(loop, change);
      const standing = rejected ?? recordOf(loop, change)?.action;
      if (standing) {
        outcomes.push({
          actionId: standing.id,
          change: standing.change,
          outcome: rejected ? "still_rejected" : "kept",
          reason: verdict.reason,
        });
      }
      return null;
    }
    proposed += 1;
    const actionId = `${runId}-${proposed}`;
    outcomes.push({
      actionId,
      change,
      dependsOnActionIds,
      outcome: "proposed",
      reason,
    });
    return actionId;
  };

  const resolution = wanted.find(({ change }) => change.kind === RESOLUTION);
  const root = propose(resolution, []);
  const isBeliefStanding = !resolution || root !== null;
  for (const want of wanted) {
    if (want === resolution) {
      continue;
    }
    // News of a resolution, and who blocks a loop, mean nothing without it.
    const isFollowing =
      want.change.kind === "mark_owed" || want.change.kind === BLOCKER;
    if (!isFollowing) {
      propose(want, []);
    } else if (isBeliefStanding) {
      propose(want, root ? [root] : []);
    }
  }
  return outcomes;
};
