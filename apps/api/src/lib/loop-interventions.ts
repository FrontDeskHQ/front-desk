import type { ServerDB } from "@live-state/sync/server";
import { undoableEntry } from "@workspace/schemas/loop-history";
import type { UndoableEntry } from "@workspace/schemas/loop-history";
import { loopChangeTarget } from "@workspace/schemas/loops";
import type { LoopBefore } from "@workspace/schemas/loops";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import {
  isByPerson,
  readWaitingActions,
  requireLoopAction,
} from "./loop-actions";
import { recordHumanDecision, wakeLoop } from "./loop-events";
import { recordLoopHistory } from "./loop-history";

export const assignLoopInputSchema = z.object({
  loopId: z.string(),
  ownerUserId: z.string(),
});
export const snoozeLoopInputSchema = z.object({
  loopId: z.string(),
  /** Null ends the snooze. */
  until: z.coerce.date().nullable(),
});
export const undoInputSchema = z.object({
  entryId: z.string(),
  loopId: z.string(),
});

type Db = ServerDB<typeof schema>;
interface LoopRef {
  loopId: string;
  organizationId: string;
}

export const requireLoop = async (db: Db, loopId: string) => {
  const loop = await db.loop.one(loopId).get();
  if (!loop) {
    throw errors.notFound("loop", { id: loopId });
  }
  return loop;
};

export const runAssignLoop = async (
  db: Db,
  loop: LoopRef,
  { ownerUserId, userId }: { ownerUserId: string; userId: string }
): Promise<void> => {
  const { loopId, organizationId } = loop;
  const member = await db.organizationUser
    .first({ enabled: true, organizationId, userId: ownerUserId })
    .get();
  if (!member) {
    throw errors.badRequest(
      "OWNER_NOT_IN_ORGANIZATION",
      "This person isn't a member of this workspace"
    );
  }
  await withLockedLoop(loopId, async (trx) => {
    const before = (await requireLoop(trx, loopId)).ownerUserId;
    if (before === ownerUserId) {
      return;
    }
    await trx.loop.update(loopId, { ownerUserId, updatedAt: new Date() });
    await recordLoopHistory(trx, loop, {
      before,
      ownerUserId,
      type: "owner_changed",
      userId,
    });
  });
};

export const runSnoozeLoop = async (
  loop: LoopRef,
  { until, userId }: { until: Date | null; userId: string }
): Promise<void> => {
  const { loopId } = loop;
  if (until && until <= new Date()) {
    throw errors.badRequest("SNOOZE_IN_THE_PAST", "Pick a time in the future");
  }
  await withLockedLoop(loopId, async (trx) => {
    const { snoozedUntil } = await requireLoop(trx, loopId);
    if (snoozedUntil?.getTime() === until?.getTime()) {
      return;
    }
    await trx.loop.update(loopId, {
      snoozedUntil: until,
      updatedAt: new Date(),
    });
    await recordLoopHistory(trx, loop, {
      before: snoozedUntil?.toISOString() ?? null,
      type: "snoozed",
      until: until?.toISOString() ?? null,
      userId,
    });
  });
};

/**
 * Turns down everything that waits, and takes the customers as up to date. The
 * loop stays unresolved: it is only out of the way until something happens.
 */
export const runMarkNotNeeded = async (
  loop: LoopRef,
  userId: string
): Promise<void> => {
  const { loopId } = loop;
  await withLockedLoop(loopId, async (trx) => {
    const { notNeededAt } = await requireLoop(trx, loopId);
    if (notNeededAt) {
      return;
    }
    const now = new Date();
    const waiting = await readWaitingActions(trx, loopId);
    if (waiting.some(({ sendAt }) => sendAt)) {
      throw errors.conflict("REPLY_ON_ITS_WAY", "A reply is being sent");
    }
    for (const { id } of waiting) {
      await trx.loopAction.update(id, {
        decidedByUserId: userId,
        status: "rejected",
        updatedAt: now,
      });
    }
    const owed = await trx.concern.where({ loopId, state: "owed" }).get();
    for (const { id } of owed) {
      await trx.concern.update(id, { state: "current", updatedAt: now });
    }
    await trx.loop.update(loopId, { notNeededAt: now, updatedAt: now });
    await recordLoopHistory(trx, loop, {
      before: {
        concerns: Object.fromEntries(owed.map(({ id }) => [id, "owed"])),
      },
      rejected: waiting.map(({ change, id: actionId }) => ({
        actionId,
        change,
      })),
      type: "marked_not_needed",
      userId,
    });
  });
};

const restore = async (
  trx: Db,
  loopId: string,
  { concerns = {}, labels = {}, ...columns }: LoopBefore
): Promise<void> => {
  const updatedAt = new Date();
  await trx.loop.update(loopId, { ...columns, updatedAt });
  for (const [id, state] of Object.entries(concerns)) {
    await trx.concern.update(id, { state, updatedAt });
  }
  for (const [labelId, enabled] of Object.entries(labels)) {
    await trx.loopLabel.update(`${loopId}:${labelId}`, { enabled });
  }
};

/** Has an action wait again. One proposed since for the same thing gives way. */
const waitAgain = async (
  trx: Db,
  loop: LoopRef,
  actionId: string
): Promise<void> => {
  const { change } = await requireLoopAction(trx, actionId);
  const updatedAt = new Date();
  for (const other of await readWaitingActions(trx, loop.loopId)) {
    if (loopChangeTarget(other.change) === loopChangeTarget(change)) {
      if (other.sendAt || isByPerson(other)) {
        throw errors.conflict(
          "ANOTHER_REPLY_WAITS",
          "Another reply to this customer has taken its place"
        );
      }
      await trx.loopAction.update(other.id, { status: "withdrawn", updatedAt });
    }
  }
  await trx.loopAction.update(actionId, {
    decidedByUserId: null,
    status: "waiting",
    updatedAt,
  });
};

/** Puts back what the entry changed. */
const revert = async (
  trx: Db,
  loop: LoopRef,
  entry: UndoableEntry
): Promise<void> => {
  const { loopId } = loop;
  switch (entry.type) {
    case "owner_changed": {
      await trx.loop.update(loopId, {
        ownerUserId: entry.before,
        updatedAt: new Date(),
      });
      break;
    }
    case "snoozed": {
      await trx.loop.update(loopId, {
        snoozedUntil: entry.before ? new Date(entry.before) : null,
        updatedAt: new Date(),
      });
      break;
    }
    case "marked_not_needed": {
      await trx.loop.update(loopId, { notNeededAt: null });
      await restore(trx, loopId, entry.before);
      for (const { actionId } of entry.rejected) {
        await waitAgain(trx, loop, actionId);
      }
      break;
    }
    case "action_executed":
    case "action_rejected": {
      // Last things first.
      for (const { before } of entry.followed.toReversed()) {
        await restore(trx, loopId, before);
      }
      if (entry.type === "action_executed") {
        await restore(trx, loopId, entry.before);
      }
      for (const { actionId } of [entry, ...entry.followed]) {
        await waitAgain(trx, loop, actionId);
      }
      await recordHumanDecision(trx, loop, {
        change: entry.change,
        decision: "undone",
      });
      break;
    }
    default: {
      entry satisfies never;
    }
  }
};

/** Undoes what a person did last, until something else happens on the loop. */
export const runUndo = async (
  loop: LoopRef,
  { entryId, userId }: { entryId: string; userId: string }
): Promise<void> => {
  const { loopId } = loop;
  const isDecision = await withLockedLoop(loopId, async (trx) => {
    const last = undoableEntry(
      await trx.loopHistoryEntry.where({ loopId }).get()
    );
    if (last?.id !== entryId) {
      throw errors.conflict(
        "LOOP_CHANGED",
        "Something else happened since, so this can't be undone"
      );
    }
    await revert(trx, loop, last.entry);
    await recordLoopHistory(trx, loop, { entryId, type: "undone", userId });
    return (
      last.entry.type === "action_executed" ||
      last.entry.type === "action_rejected"
    );
  });
  if (isDecision) {
    wakeLoop(loopId);
  }
};
