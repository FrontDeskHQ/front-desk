import type { ServerDB } from "@live-state/sync/server";
import {
  loopActionOutcomeSchema,
  loopSnapshotSchema,
} from "@workspace/schemas/loops";
import type { LoopActionOutcome, LoopEvent } from "@workspace/schemas/loops";
import { ulid } from "ulid";
import { z } from "zod";

import type { schema } from "../live-state/schema";
import { errors, isUniqueViolation } from "./errors";
import { areWorkerJobsEnabled } from "./feature-flag";

export const startLoopRunInputSchema = z.object({ loopId: z.string() });
export const finishLoopRunInputSchema = z.object({
  actions: z.array(loopActionOutcomeSchema),
  runId: z.string(),
  /** Null when every thread of the loop is deleted. */
  snapshot: loopSnapshotSchema.nullable(),
});

type Db = ServerDB<typeof schema>;

/** Long enough for the queue's own retries to finish first. */
const SWEEP_AFTER_MS = 5 * 60_000;
const SWEEP_WINDOW_MS = 24 * 3_600_000;

/**
 * Leaves an event for the loop's next run. Call it in the transaction that
 * makes the event true, and `enqueueLoopRun` once that has committed.
 */
export const recordLoopEvent = async (
  trx: Db,
  {
    event,
    loopId,
    organizationId,
  }: { event: LoopEvent; loopId: string; organizationId: string }
): Promise<void> => {
  await trx.loopEvent.insert({
    createdAt: new Date(),
    event,
    id: ulid().toLowerCase(),
    loopId,
    loopRunId: null,
    organizationId,
  });
};

const skipped = (
  reason: "loop_not_found" | "nothing_new" | "workspace_disabled"
) => ({ outcome: "skipped", reason }) as const;

/**
 * Starts the loop's next run with every event waiting for it. A run that never
 * finished is resumed with the events it had, and newer ones wait their turn,
 * so a loop never has two unfinished runs.
 */
export const runStartLoopRun = async (
  db: Db,
  { loopId }: z.infer<typeof startLoopRunInputSchema>
) => {
  const loop = await db.loop.one(loopId).get();
  if (!loop) {
    return skipped("loop_not_found");
  }
  const { organizationId } = loop;
  if (!areWorkerJobsEnabled(organizationId)) {
    return skipped("workspace_disabled");
  }

  try {
    return await db.transaction(async ({ trx }) => {
      const runs = await trx.loopRun.where({ loopId }).get();
      const unfinished = runs.find((run) => !run.completedAt);
      const number = unfinished?.number ?? runs.length + 1;
      const runId = `${loopId}:${number}`;
      const events = await trx.loopEvent
        .where({ loopId, loopRunId: unfinished ? runId : null })
        .get();
      if (!unfinished) {
        if (events.length === 0) {
          return skipped("nothing_new");
        }
        await trx.loopRun.insert({
          actions: null,
          completedAt: null,
          id: runId,
          loopId,
          number,
          organizationId,
          snapshot: null,
          startedAt: new Date(),
        });
        for (const { id } of events) {
          await trx.loopEvent.update(id, { loopRunId: runId });
        }
      }
      return {
        events: events
          .toSorted((a, b) => a.id.localeCompare(b.id))
          .map(({ event }) => event),
        number,
        outcome: "started",
        resumed: unfinished !== undefined,
        runId,
      } as const;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw errors.conflict(
        "LOOP_RUN_ALREADY_STARTED",
        "Another worker started this run first"
      );
    }
    throw error;
  }
};

/**
 * An action can be rejected while the run is deciding about it. The save is then
 * refused, and the retry decides with the actions as they are now.
 */
const requireWaitingAction = async (
  trx: Db,
  { actionId, loopId }: { actionId: string; loopId: string }
): Promise<void> => {
  const action = await trx.loopAction.one(actionId).get();
  if (action?.loopId !== loopId) {
    throw errors.notFound("loop action", { id: actionId });
  }
  if (action.status !== "waiting") {
    throw errors.conflict(
      "LOOP_ACTION_CHANGED",
      "This action stopped waiting during the run"
    );
  }
};

const applyActionOutcome = async (
  trx: Db,
  action: LoopActionOutcome,
  { loopId, organizationId }: { loopId: string; organizationId: string }
): Promise<void> => {
  const { actionId: id, change, outcome, reason } = action;
  const updatedAt = new Date();
  if ("dependsOnActionId" in action && action.dependsOnActionId) {
    await requireWaitingAction(trx, {
      actionId: action.dependsOnActionId,
      loopId,
    });
  }
  switch (outcome) {
    case "proposed": {
      await trx.loopAction.insert({
        change,
        createdAt: updatedAt,
        dependsOnActionId: action.dependsOnActionId,
        id,
        loopId,
        organizationId,
        reason,
        status: "waiting",
        updatedAt,
      });
      break;
    }
    case "updated": {
      await requireWaitingAction(trx, { actionId: id, loopId });
      await trx.loopAction.update(id, {
        change,
        dependsOnActionId: action.dependsOnActionId,
        reason,
        updatedAt,
      });
      break;
    }
    case "withdrawn": {
      await requireWaitingAction(trx, { actionId: id, loopId });
      await trx.loopAction.update(id, { status: "withdrawn", updatedAt });
      break;
    }
    default: {
      // `kept` and `still_rejected` leave the action as it is.
      break;
    }
  }
};

/** Saves a run's snapshot and its actions together, once. */
export const runFinishLoopRun = (
  db: Db,
  { actions, runId, snapshot }: z.infer<typeof finishLoopRunInputSchema>
): Promise<{ outcome: "already_finished" | "finished" }> =>
  db.transaction(async ({ trx }) => {
    const run = await trx.loopRun.one(runId).get();
    if (!run) {
      throw errors.notFound("loop run", { id: runId });
    }
    if (run.completedAt) {
      return { outcome: "already_finished" };
    }
    for (const action of actions) {
      await applyActionOutcome(trx, action, run);
    }
    await trx.loopRun.update(runId, {
      actions,
      completedAt: new Date(),
      snapshot,
    });
    return { outcome: "finished" };
  });

/**
 * Loops with a recent event no run has picked up, or a recent run that never
 * finished, because the job was never queued or failed every attempt. Older
 * ones are picked up when something else happens on the loop.
 */
export const runListStalledLoops = async (
  db: Db
): Promise<{ loopIds: string[] }> => {
  const now = Date.now();
  const from = new Date(now - SWEEP_WINDOW_MS);
  const until = new Date(now - SWEEP_AFTER_MS);
  // Live-State applies one range operator per condition.
  const [events, runs] = await Promise.all([
    db.loopEvent
      .where({
        $and: [
          { loopRunId: null },
          { createdAt: { $gte: from } },
          { createdAt: { $lt: until } },
        ],
      })
      .get(),
    db.loopRun
      .where({
        $and: [
          { completedAt: null },
          { startedAt: { $gte: from } },
          { startedAt: { $lt: until } },
        ],
      })
      .get(),
  ]);
  const loopIds = [...events, ...runs]
    .filter(({ organizationId }) => areWorkerJobsEnabled(organizationId))
    .map(({ loopId }) => loopId);
  return { loopIds: [...new Set(loopIds)] };
};
