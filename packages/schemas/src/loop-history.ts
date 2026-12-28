import { isLoopReply } from "./loops";
import type {
  ConcernUpdate,
  LoopActionStatus,
  LoopBefore,
  LoopChange,
} from "./loops";

interface ActionRef {
  actionId: string;
  change: LoopChange;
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
  | (ActionRef & {
      followed: FollowedAction[];
      type: "action_rejected";
      userId: string;
    })
  | (ActionRef & { reason: string; type: "action_withdrawn" })
  /** A reply somebody sent didn't go out. It waits for them again. */
  | (ActionRef & { reason: string; type: "send_stopped"; userId: string })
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

/** Bookkeeping that follows from what a person did, so it is no news. */
const isAgentsBlocker = (entry: LoopHistoryEntry): boolean =>
  entry.type === "action_executed" &&
  entry.userId === null &&
  entry.change.kind === "set_blocker";

/**
 * The entry that can still be undone: what a person did last, until something
 * else happens on the loop. A sent message stays sent.
 */
export const undoableEntry = <
  E extends { entry: LoopHistoryEntry; id: string },
>(
  history: readonly E[]
): (E & { entry: UndoableEntry }) | null => {
  let last: E | undefined;
  for (const item of history) {
    if (!isAgentsBlocker(item.entry) && (!last || item.id > last.id)) {
      last = item;
    }
  }
  if (!last) {
    return null;
  }
  const { entry } = last;
  switch (entry.type) {
    case "action_executed": {
      return entry.userId && !isLoopReply(entry.change)
        ? { ...last, entry }
        : null;
    }
    case "action_rejected":
    case "marked_not_needed":
    case "owner_changed":
    case "snoozed": {
      return { ...last, entry };
    }
    default: {
      return null;
    }
  }
};
