import {
  autonomyKindOf,
  isConcernEvent,
  isConclusiveWitness,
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
  LoopWitness,
} from "@workspace/schemas/loops";

import type { Loop as FullLoop } from "./describe-loop";
import { judgeChanges } from "./judge-changes";
import type { Conflict, Verdict } from "./judge-changes";
import type { LinkedWork } from "./linked-work";

type Action = FullLoop["actions"][number] & { change: LoopRecordChange };
/** Replies are left to `proposeNextSteps`. */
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

/** Whether the team told the Agent to leave this kind of change alone. */
const isOff = (loop: Loop, change: LoopRecordChange): boolean => {
  const kind = autonomyKindOf(change);
  return kind !== null && loop.autonomy[kind] === "off";
};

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
  return wanted.filter(({ change }) => !isOff(loop, change));
};

/** Why a waiting action makes no sense any more, whatever anyone believes. */
const obsoleteReason = (
  change: LoopRecordChange,
  loop: Loop
): string | null => {
  if (isOff(loop, change)) {
    return "The team turned this kind of action off.";
  }
  switch (change.kind) {
    case "set_title": {
      return change.to === loop.title ? "The loop has this title." : null;
    }
    case "set_priority": {
      return change.to === loop.priority ? "The loop has this priority." : null;
    }
    case "set_resolution": {
      return change.to === loop.resolution
        ? "The loop has this resolution."
        : null;
    }
    case "set_blocker": {
      return change.to === loop.blocker ? "The loop has this blocker." : null;
    }
    case "add_label": {
      if (hasLabel(loop, change.label)) {
        return "The loop has this label.";
      }
      return loop.workspaceLabels.some(({ id }) => id === change.label.id)
        ? null
        : "The workspace no longer uses this label.";
    }
    case "remove_label": {
      return hasLabel(loop, change.label)
        ? null
        : "The loop no longer has this label.";
    }
    case "mark_owed": {
      const concern = loop.concerns.find(({ id }) => id === change.concernId);
      return concern?.state === "current"
        ? null
        : "The concern is not current any more.";
    }
    default: {
      return null;
    }
  }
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

export const inWords = (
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

/** What the snapshot says when it doesn't ask for a waiting action's change. */
const beliefWithout = (
  { kind }: LoopRecordChange,
  { labels, priority, resolution, title }: LoopSnapshot
): { belief: string; beliefReason: string } => {
  switch (kind) {
    case "set_title": {
      return {
        belief: "The recorded title is right",
        beliefReason: title.reason,
      };
    }
    case "set_resolution": {
      return {
        belief: "The recorded resolution is right",
        beliefReason: resolution.reason,
      };
    }
    case "set_priority": {
      return {
        belief: "The recorded priority is right",
        beliefReason: priority.reason,
      };
    }
    case "set_blocker": {
      return {
        belief: "The loop waits on who is recorded",
        beliefReason:
          resolution.value === "unresolved"
            ? resolution.blocker.reason
            : resolution.reason,
      };
    }
    case "add_label": {
      return { belief: "Not this label", beliefReason: labels.reason };
    }
    case "remove_label": {
      return { belief: "The label fits", beliefReason: labels.reason };
    }
    default: {
      return {
        belief: "No update is due",
        beliefReason:
          "They know where things stand, or nothing changed for them.",
      };
    }
  }
};

/** The rejection a change runs into, the closest one first. */
const rejectionOf = (
  loop: Loop,
  change: LoopRecordChange
): Action | undefined => {
  const rejected = loop.actions.filter(({ status }) => status === "rejected");
  return (
    rejected.findLast((action) => isSameLoopChange(action.change, change)) ??
    rejected.findLast((action) => isRejectedLoopChange(action.change, change))
  );
};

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

/** What a model has to judge at this target, if the snapshot goes against it. */
const conflictOf = (
  { current, want }: { current?: Action; want?: Wanted },
  { loop, snapshot }: { loop: Loop; snapshot: LoopSnapshot }
): Omit<Conflict, "target"> | null => {
  const rejected = want && rejectionOf(loop, want.change);
  if (
    (isWithdrawal(want?.change) && !rejected) ||
    (current && want && isSameLoopChange(want.change, current.change))
  ) {
    return null;
  }
  const action = current ?? rejected;
  if (!action) {
    const record = want && recordOf(loop, want.change);
    return record
      ? {
          belief: inWords(want.change, loop),
          beliefReason: want.reason,
          proposal: inWords(record.change, loop),
          proposalReason: record.action?.reason ?? null,
          rejected: null,
          since: record.action?.updatedAt ?? null,
          status: "recorded",
        }
      : null;
  }
  return {
    ...(want
      ? { belief: inWords(want.change, loop), beliefReason: want.reason }
      : beliefWithout(action.change, snapshot)),
    proposal: inWords(action.change, loop),
    proposalReason: action.reason,
    rejected: rejected
      ? { at: rejected.updatedAt, suggestion: inWords(rejected.change, loop) }
      : null,
    since: action.updatedAt,
    status: current ? "waiting" : "rejected",
  };
};

/** Whether what a witness points to is still there, and not reopened since. */
const isWitnessStanding = (witness: LoopWitness, loop: Loop): boolean =>
  witness.kind === "entity_settled"
    ? loop.linkedWork.some(
        ({ closedAt, externalKey }) =>
          externalKey === witness.externalKey && closedAt === witness.closedAt
      )
    : loop.threads.some(({ messages }) =>
        messages.some(({ id }) => id === witness.messageId)
      );

/** Whether the same resolution needs the witness that the snapshot has now. */
const needsNewWitness = (
  want: Wanted,
  current: Action,
  loop: Loop
): boolean => {
  if (want.change.kind !== RESOLUTION || current.change.kind !== RESOLUTION) {
    return false;
  }
  const { witness } = current.change;
  return (
    (isConclusiveWitness(want.change.witness) &&
      !isConclusiveWitness(witness)) ||
    (witness !== undefined && !isWitnessStanding(witness, loop))
  );
};

/**
 * The half of the propose block that keeps what the loop says right: turns what
 * the run believes into actions. The snapshot
 * judges the loop fresh every time, so it can differ from an action for no
 * reason. Where it agrees, or nothing stands in the way, this decides by itself.
 * Where it goes against an action that waits or was rejected, or against what the
 * loop already says, a model says whether there is cause. It never comes up with
 * a third value.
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
      isLoopReply(change) ? [] : [{ ...action, change }]
    ),
  };
  const outcomes: LoopActionOutcome[] = [];
  const leave = (
    { change, id: actionId }: Action,
    outcome: "kept" | "still_rejected" | "withdrawn",
    reason: string
  ): void => {
    outcomes.push({ actionId, change, outcome, reason });
  };

  const waiting = new Map<string, Action>();
  for (const action of loop.actions) {
    if (action.status === "waiting") {
      const obsolete = obsoleteReason(action.change, loop);
      if (obsolete) {
        leave(action, "withdrawn", obsolete);
      } else {
        waiting.set(loopChangeTarget(action.change), action);
      }
    }
  }
  const wanted = new Map(
    wantedChanges(loop, snapshot).map((want) => [
      loopChangeTarget(want.change),
      want,
    ])
  );
  const at = (target: string) => ({
    current: waiting.get(target),
    want: wanted.get(target),
  });

  const resolutionConflict = conflictOf(at(RESOLUTION), { loop, snapshot });
  const targets = [...new Set([...waiting.keys(), ...wanted.keys()])].filter(
    (target) => target !== RESOLUTION
  );
  const conflicts = targets.flatMap((target) => {
    const { current } = at(target);
    // These follow the resolution below, so there is nothing to judge.
    const isFollowing =
      (current?.dependsOnActionId &&
        (resolutionConflict || !waiting.has(RESOLUTION))) ||
      (target === BLOCKER && snapshot.resolution.value !== "unresolved");
    const conflict = isFollowing
      ? null
      : conflictOf(at(target), { loop, snapshot });
    return conflict ? [{ ...conflict, target }] : [];
  });
  if (resolutionConflict) {
    conflicts.unshift({ ...resolutionConflict, target: RESOLUTION });
  }
  const verdicts = events.some(isConcernEvent)
    ? await judgeChanges(conflicts, { events, linkedWork, loop })
    : new Map(conflicts.map(({ target }) => [target, NOTHING_NEW]));

  /** The resolution action that waits, once it is settled below. */
  let root: { change: LoopRecordChange; id: string } | null = null;
  let proposed = 0;
  const save = (want: Wanted, current: Action | undefined): string => {
    proposed += current ? 0 : 1;
    const actionId = current?.id ?? `${runId}-${proposed}`;
    outcomes.push({
      ...want,
      actionId,
      // Nobody is owed news of a resolution that isn't decided yet, and nobody
      // blocks a loop before it is reopened.
      dependsOnActionId:
        want.change.kind === "mark_owed" || want.change.kind === BLOCKER
          ? (root?.id ?? null)
          : null,
      outcome: current ? "updated" : "proposed",
    });
    return actionId;
  };

  /** Decides about one target. Returns the action that waits there afterwards. */
  const settle = (target: string): typeof root => {
    const { current, want } = at(target);
    const verdict = verdicts.get(target);
    if (verdict && !verdict.isChanged) {
      const rejected = want && rejectionOf(loop, want.change);
      const record = want && recordOf(loop, want.change);
      if (current) {
        leave(current, "kept", verdict.reason);
      } else if (rejected) {
        leave(rejected, "still_rejected", verdict.reason);
      } else if (record?.action) {
        leave(record.action, "kept", verdict.reason);
      }
      return current ?? null;
    }
    if (
      want &&
      (!current ||
        verdict ||
        (isWithdrawal(want.change) && !isWithdrawal(current.change)) ||
        needsNewWitness(want, current, loop))
    ) {
      return { change: want.change, id: save(want, current) };
    }
    if (current && verdict) {
      leave(current, "withdrawn", verdict.reason);
      return null;
    }
    return current ?? null;
  };

  root = settle(RESOLUTION);
  const standing =
    root?.change.kind === RESOLUTION ? root.change.to : loop.resolution;
  const isBeliefStanding = standing === snapshot.resolution.value;
  const isRootUpdated =
    root?.id === waiting.get(RESOLUTION)?.id &&
    verdicts.get(RESOLUTION)?.isChanged === true;

  for (const target of targets) {
    const { current, want } = at(target);
    if (target === BLOCKER && standing !== "unresolved") {
      if (current) {
        leave(current, "withdrawn", "Nobody blocks a resolved loop.");
      }
    } else if (
      !current &&
      want?.change.kind === "mark_owed" &&
      !isBeliefStanding
    ) {
      // It would be news of a resolution that doesn't stand.
      continue;
    } else if (
      current?.dependsOnActionId &&
      (current.dependsOnActionId !== root?.id || isRootUpdated)
    ) {
      // What it waited on changed or is gone.
      if (want && isBeliefStanding) {
        save(want, current);
      } else {
        leave(
          current,
          "withdrawn",
          "The resolution it waited on changed, and no update is due."
        );
      }
    } else {
      settle(target);
    }
  }
  return outcomes;
};
