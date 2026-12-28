import type { ServerDB } from "@live-state/sync/server";
import { isLoopReply, UNDO_SEND_MS } from "@workspace/schemas/loops";
import type { LoopReply } from "@workspace/schemas/loops";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import {
  executeAction,
  executeFollowing,
  queueRepliedThreads,
  readWaitingActions,
  replyObstacle,
  requireLoopAction,
  withdrawFollowing,
} from "./loop-actions";
import type { LoopAction, ReplyAction } from "./loop-actions";
import { recordExecutions, recordLoopHistory } from "./loop-history";
import type { ExecutionToRecord } from "./loop-history";
import { enqueueLoopSend } from "./queue";

/** Long enough for the queue's own retries to finish first. */
const OVERDUE_AFTER_MS = 60_000;

const draftSchema = z.string().trim().min(1).max(20_000);

export const sendRepliesInputSchema = z.object({
  loopId: z.string(),
  replies: z
    .array(
      z.object({
        /** Of the draft that waits. For a new reply, an id the caller made. */
        actionId: z.string().min(1),
        concernId: z.string(),
        text: draftSchema,
      })
    )
    .min(1)
    .max(50),
});
export const loopIdInputSchema = z.object({ loopId: z.string() });
export const saveDraftInputSchema = z.object({
  actionId: z.string(),
  text: draftSchema,
});

type Db = ServerDB<typeof schema>;
interface LoopRef {
  loopId: string;
  organizationId: string;
}

const requireWaitingReply = (action: LoopAction): ReplyAction => {
  const { change, sendAt, status } = action;
  if (!isLoopReply(change)) {
    throw errors.badRequest("LOOP_ACTION_NOT_A_REPLY", "This isn't a reply");
  }
  if (status !== "waiting" || sendAt) {
    throw errors.conflict(
      "LOOP_ACTION_CHANGED",
      "This reply was sent or withdrawn in the meantime"
    );
  }
  return { ...action, change };
};

/** Keeps what a person made of a draft. From then on the Agent leaves it. */
const editDraft = async (
  trx: Db,
  action: ReplyAction,
  { text, userId }: { text: string; userId: string }
): Promise<ReplyAction> => {
  if (action.change.draft === text) {
    return action;
  }
  const now = new Date();
  const edited = {
    // Whatever the Agent left open is theirs to judge.
    change: { ...action.change, draft: text, missing: null },
    editedAt: now,
    editedByUserId: userId,
    updatedAt: now,
  };
  await trx.loopAction.update(action.id, edited);
  await withdrawFollowing(trx, action);
  // It saves while they type, which is one edit.
  if (action.editedByUserId !== userId && !action.createdByUserId) {
    await recordLoopHistory(trx, action, {
      actionId: action.id,
      type: "draft_edited",
      userId,
    });
  }
  return { ...action, ...edited };
};

/** The draft that waits with this text, or a new one a person wrote. */
const saveReply = async (
  trx: Db,
  {
    actionId,
    concernId,
    text,
  }: z.infer<typeof sendRepliesInputSchema>["replies"][number],
  { userId, ...loop }: LoopRef & { userId: string }
): Promise<ReplyAction> => {
  const existing = await trx.loopAction.one(actionId).get();
  if (existing) {
    const action = requireWaitingReply(existing);
    if (
      action.loopId !== loop.loopId ||
      action.change.concernId !== concernId
    ) {
      throw errors.notFound("loop action", { id: actionId });
    }
    return await editDraft(trx, action, { text, userId });
  }

  const now = new Date();
  // The Agent can have proposed one while they were writing.
  for (const { change, id, sendAt } of await readWaitingActions(
    trx,
    loop.loopId
  )) {
    if (isLoopReply(change) && change.concernId === concernId) {
      if (sendAt) {
        throw errors.conflict(
          "LOOP_ACTION_CHANGED",
          "Another reply to this customer is on its way"
        );
      }
      await trx.loopAction.update(id, { status: "withdrawn", updatedAt: now });
      await withdrawFollowing(trx, { id, loopId: loop.loopId });
      await recordLoopHistory(trx, loop, {
        actionId: id,
        change,
        reason: "Somebody wrote a reply of their own.",
        type: "action_withdrawn",
      });
    }
  }
  const change: LoopReply = {
    concernId,
    draft: text,
    kind: "reply",
    missing: null,
    sources: [],
  };
  const action = {
    change,
    createdAt: now,
    createdByUserId: userId,
    decidedByUserId: null,
    dependsOnActionIds: [],
    editedAt: null,
    editedByUserId: null,
    id: actionId,
    ...loop,
    messageId: null,
    reason: "Somebody wrote it.",
    sendAt: null,
    status: "waiting",
    updatedAt: now,
  };
  await trx.loopAction.insert(action);
  return action;
};

/**
 * Sends replies as this person, after a few seconds in which they can still stop
 * it. Everything that would stop a reply is checked now, and again when it goes.
 */
export const runSendReplies = async (
  db: Db,
  loop: LoopRef,
  {
    replies,
    userId,
  }: Pick<z.infer<typeof sendRepliesInputSchema>, "replies"> & {
    userId: string;
  }
): Promise<{ sendAt: Date }> => {
  const { loopId } = loop;
  // Otherwise every attempt to send it would fail later.
  if (!(await db.user.one(userId).get())?.name) {
    throw errors.preconditionFailed(
      "REPLY_REQUIRES_SENDER",
      "Add a name to your profile before replying"
    );
  }
  const sendAt = await withLockedLoop(loopId, async (trx) => {
    const at = new Date(Date.now() + UNDO_SEND_MS);
    for (const reply of replies) {
      const action = await saveReply(trx, reply, { ...loop, userId });
      const obstacle = await replyObstacle(trx, action, loop);
      if (obstacle) {
        throw errors.conflict("REPLY_NOT_SENDABLE", obstacle.reason);
      }
      await trx.loopAction.update(action.id, {
        decidedByUserId: userId,
        sendAt: at,
        updatedAt: new Date(),
      });
    }
    return at;
  });
  enqueueLoopSend(loopId, sendAt).catch((error) => {
    console.error(`Failed to queue the replies of loop ${loopId}`, error);
  });
  return { sendAt };
};

const readOnTheirWay = async (trx: Db, loopId: string): Promise<LoopAction[]> =>
  (await readWaitingActions(trx, loopId)).filter(({ sendAt }) => sendAt);

const bringBack = async (trx: Db, { id }: LoopAction): Promise<void> => {
  await trx.loopAction.update(id, {
    decidedByUserId: null,
    sendAt: null,
    updatedAt: new Date(),
  });
};

/** Stops everything that is on its way from this loop. */
export const runCancelSend = async (loopId: string): Promise<void> => {
  await withLockedLoop(loopId, async (trx) => {
    const replies = await readOnTheirWay(trx, loopId);
    if (replies.length === 0) {
      throw errors.conflict("REPLY_ALREADY_SENT", "It was already sent");
    }
    for (const reply of replies) {
      await bringBack(trx, reply);
    }
  });
};

/**
 * Sends what is due. A reply that can't go out any more waits for a person
 * again, and the history says why. Returns when the next one is due.
 */
export const runSendDueReplies = async (
  db: Db,
  loop: LoopRef
): Promise<{ nextAt: Date | null; sent: number }> => {
  const { loopId } = loop;
  const { executions, nextAt } = await withLockedLoop(loopId, async (trx) => {
    const now = new Date();
    const done: ExecutionToRecord[] = [];
    const later: Date[] = [];
    for (const reply of await readOnTheirWay(trx, loopId)) {
      const { change, decidedByUserId: userId, id, sendAt } = reply;
      if (!sendAt || !userId || !isLoopReply(change)) {
        continue;
      }
      if (sendAt > now) {
        later.push(sendAt);
        continue;
      }
      const execution = {
        ...(await executeAction(trx, reply, {
          ...loop,
          acceptedByUserId: userId,
        })),
        dependsOnActionIds: [],
        isNew: false,
      };
      if (execution.outcome === "waiting") {
        await bringBack(trx, reply);
        await recordLoopHistory(trx, loop, {
          actionId: id,
          change,
          reason: execution.reason,
          type: "send_stopped",
          userId,
        });
      }
      const executed = [
        execution,
        ...(await executeFollowing(trx, [id], {
          ...loop,
          acceptedByUserId: userId,
        })),
      ];
      await recordExecutions(trx, loop, executed, userId);
      done.push(...executed);
    }
    const [next] = later.toSorted((a, b) => a.getTime() - b.getTime());
    return { executions: done, nextAt: next ?? null };
  });
  await queueRepliedThreads(db, executions);
  return {
    nextAt,
    sent: executions.filter(
      ({ change, outcome }) => outcome === "executed" && isLoopReply(change)
    ).length,
  };
};

/** Loops with replies that should have gone out, because the job was lost. */
export const runListOverdueSends = async (
  db: Db
): Promise<{ loopIds: string[] }> => {
  const overdue = await db.loopAction
    .where({
      sendAt: { $lt: new Date(Date.now() - OVERDUE_AFTER_MS) },
      status: "waiting",
    })
    .get();
  return { loopIds: [...new Set(overdue.map(({ loopId }) => loopId))] };
};

export const runSaveDraft = async (
  loopId: string,
  {
    actionId,
    ...edit
  }: z.infer<typeof saveDraftInputSchema> & { userId: string }
): Promise<void> => {
  await withLockedLoop(loopId, async (trx) => {
    const action = requireWaitingReply(await requireLoopAction(trx, actionId));
    await editDraft(trx, action, edit);
  });
};
