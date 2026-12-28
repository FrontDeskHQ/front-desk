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
  | {
      before: string | null;
      ownerUserId: string;
      type: "owner_changed";
      userId: string;
    };
