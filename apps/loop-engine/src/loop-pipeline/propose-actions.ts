import { loopChangeTarget } from "@workspace/schemas/loops";
import type {
  LoopActionOutcome,
  LoopChange,
  LoopEvent,
  LoopSnapshot,
} from "@workspace/schemas/loops";

import type { Loop } from "./describe-loop";
import { judgeChanges } from "./judge-changes";
import type { Conflict } from "./judge-changes";
import type { LinkedWork } from "./linked-work";

type Action = Loop["actions"][number];
/** A change the snapshot asks for. */
interface Wanted {
  change: LoopChange;
  reason: string;
}

const RESOLUTION = "set_resolution";
const BLOCKER = "set_blocker";

const isSameChange = (a: LoopChange, b: LoopChange): boolean =>
  loopChangeTarget(a) === loopChangeTarget(b) &&
  ("value" in a && "value" in b ? a.value === b.value : true);

/** Everything in the snapshot that the loop doesn't say yet. */
const wantedChanges = (
  loop: Loop,
  { labels, owed, priority, resolution, title }: LoopSnapshot
): Wanted[] => {
  const wanted: Wanted[] = [
    {
      change: { kind: "set_priority", value: priority.value },
      reason: priority.reason,
    },
    ...labels.value.map((label) => ({
      change: { kind: "add_label" as const, label },
      reason: labels.reason,
    })),
    // Without a reason it already was owed.
    ...owed.flatMap(({ concernId, reason }) =>
      reason === null
        ? []
        : [{ change: { concernId, kind: "mark_owed" as const }, reason }]
    ),
  ];
  if (title.value !== loop.title) {
    wanted.push({
      change: { kind: "set_title", value: title.value },
      reason: title.reason,
    });
  }
  if (resolution.value !== loop.resolution) {
    wanted.push({
      change: { kind: RESOLUTION, value: resolution.value },
      reason: resolution.reason,
    });
  }
  if (resolution.value === "unresolved") {
    wanted.push({
      change: { kind: "set_blocker", value: resolution.blocker.value },
      reason: resolution.blocker.reason,
    });
  }
  return wanted;
};

/** Why a waiting action makes no sense any more, whatever anyone believes. */
const obsoleteReason = (change: LoopChange, loop: Loop): string | null => {
  switch (change.kind) {
    case "set_title": {
      return change.value === loop.title ? "The loop has this title." : null;
    }
    case "set_resolution": {
      return change.value === loop.resolution
        ? "The loop has this resolution."
        : null;
    }
    case "add_label": {
      return loop.labels.some(({ id }) => id === change.label.id)
        ? null
        : "The workspace no longer uses this label.";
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

const customerOf = (loop: Loop, concernId: string): string => {
  const concern = loop.concerns.find(({ id }) => id === concernId);
  const thread = loop.threads.find(({ id }) => id === concern?.threadId);
  const name = thread?.messages.find(({ from }) => from === "customer");
  return `${name?.authorName ?? "the customer"} (${concern?.gist ?? ""})`;
};

const inWords = (change: LoopChange, loop: Loop): string => {
  switch (change.kind) {
    case "set_title": {
      return `Change the title to ${JSON.stringify(change.value)}`;
    }
    case "set_priority": {
      return `Set the priority to ${change.value}`;
    }
    case "set_resolution": {
      return `Set the resolution to ${change.value}`;
    }
    case "set_blocker": {
      return `Say that the loop waits on: ${change.value}`;
    }
    case "add_label": {
      return `Add the label ${JSON.stringify(change.label.name)}`;
    }
    default: {
      return `Record that we owe an update to ${customerOf(loop, change.concernId)}`;
    }
  }
};

/** What the snapshot says when it doesn't ask for a waiting action's change. */
const beliefWithout = (
  { kind }: LoopChange,
  { labels, resolution, title }: LoopSnapshot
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
    case "add_label": {
      return { belief: "Not this label", beliefReason: labels.reason };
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

/**
 * The rejection a change runs into. The Agent words a title differently every
 * time, so any rejected title counts.
 */
const rejectionOf = (loop: Loop, change: LoopChange): Action | undefined => {
  const rejected = loop.actions.filter(({ status }) => status === "rejected");
  return (
    rejected.findLast((action) => isSameChange(action.change, change)) ??
    rejected.findLast(
      (action) =>
        change.kind === "set_title" && action.change.kind === "set_title"
    )
  );
};

/** What a model has to judge at this target, if the snapshot goes against it. */
const conflictOf = (
  { current, want }: { current?: Action; want?: Wanted },
  { loop, snapshot }: { loop: Loop; snapshot: LoopSnapshot }
): Omit<Conflict, "target"> | null => {
  const rejected = want && rejectionOf(loop, want.change);
  const action = current ?? rejected;
  if (
    !action ||
    (current && want && isSameChange(want.change, current.change))
  ) {
    return null;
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

/**
 * The propose block: turns what the run believes into actions. The snapshot
 * judges the loop fresh every time, so it can differ from an action for no
 * reason. Where it agrees, or nothing stands in the way, this decides by itself.
 * Where it goes against an action that waits or was rejected, a model says
 * whether there is cause. It never comes up with a third value.
 *
 * The resolution is settled first. When the snapshot's own resolution does not
 * stand, what it says about the blocker and about who is owed doesn't either.
 */
export const proposeActions = async ({
  events,
  linkedWork,
  loop,
  runId,
  snapshot,
}: {
  events: LoopEvent[];
  linkedWork: LinkedWork[];
  loop: Loop;
  runId: string;
  snapshot: LoopSnapshot;
}): Promise<LoopActionOutcome[]> => {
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
    const { current, want } = at(target);
    // These follow the resolution below, so there is nothing to judge.
    const isFollowing =
      (current?.dependsOnActionId &&
        (resolutionConflict || !waiting.has(RESOLUTION))) ||
      (target === BLOCKER && !want);
    const conflict = isFollowing
      ? null
      : conflictOf(at(target), { loop, snapshot });
    return conflict ? [{ ...conflict, target }] : [];
  });
  if (resolutionConflict) {
    conflicts.unshift({ ...resolutionConflict, target: RESOLUTION });
  }
  const verdicts =
    conflicts.length > 0
      ? await judgeChanges(conflicts, { events, linkedWork, loop })
      : new Map<string, never>();

  /** The resolution action that waits, once it is settled below. */
  let root: { change: LoopChange; id: string } | null = null;
  let proposed = 0;
  const save = (want: Wanted, current: Action | undefined): string => {
    proposed += current ? 0 : 1;
    const actionId = current?.id ?? `${runId}-${proposed}`;
    outcomes.push({
      ...want,
      actionId,
      // Nobody is owed news of a resolution that isn't decided yet.
      dependsOnActionId:
        want.change.kind === "mark_owed" ? (root?.id ?? null) : null,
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
      if (current) {
        leave(current, "kept", verdict.reason);
      } else if (rejected) {
        leave(rejected, "still_rejected", verdict.reason);
      }
      return current ?? null;
    }
    if (want && (!current || verdict)) {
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
    root?.change.kind === RESOLUTION ? root.change.value : loop.resolution;
  const isBeliefStanding = standing === snapshot.resolution.value;
  const isRootUpdated = outcomes.some(
    ({ actionId, outcome }) => outcome === "updated" && actionId === root?.id
  );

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
