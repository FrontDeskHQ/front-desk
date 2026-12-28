import { isLoopReply, loopChangeTarget } from "./loops";
import type {
  ConcernUpdate,
  LoopActionStatus,
  LoopBefore,
  LoopChange,
  LoopReply,
} from "./loops";

interface ActionRef {
  actionId: string;
  change: LoopChange;
}

interface ReplyRef extends ActionRef {
  change: LoopReply;
}

/** What became of an action that depended on the one the entry is about. */
export interface FollowedAction extends ActionRef {
  before: LoopBefore;
  outcome: Extract<LoopActionStatus, "dropped" | "executed" | "withdrawn">;
}

/** Dates are ISO strings: entries are stored as JSON. */
type SnoozedUntil = string | null;

/**
 * One thing that happened on a loop, kept as it was. People are ids: the feed
 * looks their names up. One click is one entry, whatever followed from it.
 */
export type LoopHistoryEntry =
  | (ConcernUpdate & { concernId: string })
  | (ActionRef & {
      before: LoopBefore;
      followed: FollowedAction[];
      type: "action_executed";
      /** Null when the Agent did it by itself. */
      userId: string | null;
    })
  | (ReplyRef & {
      followed: FollowedAction[];
      type: "action_rejected";
      userId: string;
    })
  | (ReplyRef & { reason: string; type: "action_withdrawn" })
  /** A reply somebody sent didn't go out. It waits for them again. */
  | (ReplyRef & { reason: string; type: "send_stopped"; userId: string })
  | { actionId: string; type: "draft_edited"; userId: string }
  | {
      before: string | null;
      ownerUserId: string;
      type: "owner_changed";
      userId: string;
    }
  | {
      before: SnoozedUntil;
      type: "snoozed";
      /** Null when they ended a snooze. */
      until: SnoozedUntil;
      userId: string;
    }
  | {
      /** The concerns it marked as current. */
      before: Required<Pick<LoopBefore, "concerns">>;
      rejected: ActionRef[];
      type: "marked_not_needed";
      userId: string;
    }
  | { entryId: string; type: "undone"; userId: string };

export type UndoableEntry = Extract<
  LoopHistoryEntry,
  {
    type:
      | "action_executed"
      | "action_rejected"
      | "marked_not_needed"
      | "owner_changed"
      | "snoozed";
  }
>;

type ExecutedEntry = Extract<LoopHistoryEntry, { type: "action_executed" }>;

/** The entries somebody took back. */
export const undoneEntryIds = (
  history: readonly { entry: LoopHistoryEntry }[]
): ReadonlySet<string> =>
  new Set(
    history.flatMap(({ entry }) =>
      entry.type === "undone" ? [entry.entryId] : []
    )
  );

const isResolution = (entry: LoopHistoryEntry): entry is ExecutedEntry =>
  entry.type === "action_executed" && entry.change.kind === "set_resolution";

/** The Agent keeping track, which is no news to a person. */
const isAgentsBookkeeping = (entry: LoopHistoryEntry): boolean =>
  entry.type === "action_executed" &&
  entry.userId === null &&
  !isLoopReply(entry.change) &&
  !isResolution(entry);

/** Whether it bears on how the loop stands, so an older resolution is history. */
const isAboutResolution = (entry: LoopHistoryEntry): boolean => {
  switch (entry.type) {
    case "action_executed": {
      return isLoopReply(entry.change) || isResolution(entry);
    }
    case "action_rejected":
    case "action_withdrawn":
    case "draft_edited":
    case "owner_changed":
    case "send_stopped":
    case "snoozed":
    case "undone": {
      return false;
    }
    case "marked_not_needed":
    case "customer_added_details":
    case "customer_asked_for_update":
    case "customer_confirmed_fixed":
    case "customer_reported":
    case "customer_said_not_fixed":
    case "customer_withdrew":
    case "team_replied": {
      return true;
    }
    default: {
      return entry satisfies never;
    }
  }
};

/** Whether something the Agent did can be undone, given what happened since. */
const isAgentsUndoable = (
  { change }: ExecutedEntry,
  since: readonly LoopHistoryEntry[]
): boolean => {
  switch (change.kind) {
    case "add_label":
    case "remove_label":
    case "set_priority":
    case "set_title": {
      return !since.some(
        (entry) =>
          entry.type === "action_executed" &&
          loopChangeTarget(entry.change) === loopChangeTarget(change)
      );
    }
    case "set_resolution": {
      return !since.some(isAboutResolution);
    }
    default: {
      return false;
    }
  }
};

const isUndoable = (entry: LoopHistoryEntry): entry is UndoableEntry => {
  switch (entry.type) {
    case "action_executed": {
      return !isLoopReply(entry.change);
    }
    case "action_rejected":
    case "marked_not_needed":
    case "owner_changed":
    case "snoozed": {
      return true;
    }
    default: {
      return false;
    }
  }
};

/**
 * The entries that can still be undone, newest first. What a person did: only
 * the last thing, until something else happens on the loop. What the Agent did:
 * until something happens to that same thing. A sent message stays sent.
 */
export const undoableEntries = <
  E extends { entry: LoopHistoryEntry; id: string },
>(
  history: readonly E[]
): (E & { entry: UndoableEntry })[] => {
  const undone = undoneEntryIds(history);
  const newestFirst = [...history].sort((a, b) => (a.id < b.id ? 1 : -1));
  const last = newestFirst.find(({ entry }) => !isAgentsBookkeeping(entry));
  const standing = newestFirst.filter(({ id }) => !undone.has(id));
  return standing.flatMap((item, index) => {
    const { entry } = item;
    const isAgents = entry.type === "action_executed" && entry.userId === null;
    const isOpen = isAgents
      ? isAgentsUndoable(
          entry,
          standing.slice(0, index).map((later) => later.entry)
        )
      : item === last;
    return isOpen && isUndoable(entry) ? [{ ...item, entry }] : [];
  });
};
