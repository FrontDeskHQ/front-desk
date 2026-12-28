import type { ServerDB } from "@live-state/sync/server";
import type { LoopHistoryEntry } from "@workspace/schemas/loop-history";
import { isLoopReply } from "@workspace/schemas/loops";
import type {
  ConcernUpdate,
  LoopActionExecution,
  LoopReply,
} from "@workspace/schemas/loops";
import { monotonicFactory } from "ulid";

import type { schema } from "../live-state/schema";

type Db = ServerDB<typeof schema>;
interface LoopRef {
  loopId: string;
  organizationId: string;
}

/** Entries written together keep the order they were written in. */
const nextId = monotonicFactory();

/**
 * Adds to the loop's history. Call it in the transaction that makes the entry
 * true. Entries are never changed or removed.
 */
export const recordLoopHistory = async (
  trx: Db,
  { loopId, organizationId }: LoopRef,
  entry: LoopHistoryEntry,
  happenedAt = new Date()
): Promise<void> => {
  await trx.loopHistoryEntry.insert({
    createdAt: new Date(),
    entry,
    happenedAt,
    id: nextId().toLowerCase(),
    loopId,
    organizationId,
  });
};

/** What messages said about a concern. */
export const recordConcernUpdates = async (
  trx: Db,
  loop: LoopRef,
  { concernId, updates }: { concernId: string; updates: ConcernUpdate[] }
): Promise<void> => {
  if (updates.length === 0) {
    return;
  }
  const messageIds = updates.map(({ messageId }) => messageId);
  const [messages, replies] = await Promise.all([
    trx.message.where({ id: { $in: messageIds } }).get(),
    trx.loopAction.where({ messageId: { $in: messageIds } }).get(),
  ]);
  const sentAt = new Map(messages.map((row) => [row.id, row.createdAt]));
  // Sending it is an entry already.
  const sentByAction = new Set(replies.map(({ messageId }) => messageId));
  for (const update of updates) {
    if (!sentByAction.has(update.messageId)) {
      await recordLoopHistory(
        trx,
        loop,
        { ...update, concernId },
        sentAt.get(update.messageId)
      );
    }
  }
};

/** One that nobody was ever shown leaves no trace when it is dropped. */
export interface ExecutionToRecord extends LoopActionExecution {
  dependsOnActionIds: string[];
  isNew: boolean;
}

const followedBy = (actionId: string, executions: ExecutionToRecord[]) =>
  executions.flatMap(({ before, outcome, ...execution }) =>
    execution.dependsOnActionIds.includes(actionId) && outcome !== "waiting"
      ? [
          {
            actionId: execution.actionId,
            before,
            change: execution.change,
            outcome,
          },
        ]
      : []
  );

/**
 * What the execute block did. What depended on another change to the loop is part
 * of that one's entry. What a reply led to is not: a sent message can't be undone,
 * and closing the loop can.
 */
export const recordExecutions = async (
  trx: Db,
  loop: LoopRef,
  executions: ExecutionToRecord[],
  userId: string | null = null
): Promise<void> => {
  const settled = new Set(
    executions
      .filter(
        ({ change, outcome }) => outcome !== "waiting" && !isLoopReply(change)
      )
      .map(({ actionId }) => actionId)
  );
  for (const execution of executions) {
    const { actionId, before, change, dependsOnActionIds, isNew, outcome } =
      execution;
    if (dependsOnActionIds.some((id) => settled.has(id))) {
      continue;
    }
    if (outcome === "executed") {
      await recordLoopHistory(trx, loop, {
        actionId,
        before,
        change,
        followed: isLoopReply(change) ? [] : followedBy(actionId, executions),
        type: "action_executed",
        userId,
      });
    } else if (outcome !== "waiting" && !isNew && isLoopReply(change)) {
      await recordLoopHistory(trx, loop, {
        actionId,
        change,
        reason: execution.reason,
        type: "action_withdrawn",
      });
    }
  }
};

/** A person rejected an action, and what depended on it went with it. */
export const recordRejection = async (
  trx: Db,
  loop: LoopRef,
  {
    action: { change, id: actionId },
    dependents,
    userId,
  }: {
    action: { change: LoopReply; id: string };
    dependents: ExecutionToRecord[];
    userId: string;
  }
): Promise<void> => {
  await recordLoopHistory(trx, loop, {
    actionId,
    change,
    followed: followedBy(actionId, dependents),
    type: "action_rejected",
    userId,
  });
};
