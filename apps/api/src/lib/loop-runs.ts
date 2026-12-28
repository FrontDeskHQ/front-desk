import type { ServerDB } from "@live-state/sync/server";
import {
  isLoopReply,
  loopActionOutcomeSchema,
  loopNextStepsSchema,
  loopSnapshotSchema,
} from "@workspace/schemas/loops";
import type {
  LoopActionExecution,
  LoopActionOutcome,
} from "@workspace/schemas/loops";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors, isUniqueViolation } from "./errors";
import { areWorkerJobsEnabled } from "./feature-flag";
import {
  executeWaitingActions,
  queueRepliedThreads,
  readWaitingActions,
} from "./loop-actions";
import { recordLoopHistory } from "./loop-history";

export const startLoopRunInputSchema = z.object({ loopId: z.string() });
export const finishLoopRunInputSchema = z.object({
  actions: z.array(loopActionOutcomeSchema),
  /** Null when every thread of the loop is deleted. */
  nextSteps: loopNextStepsSchema.nullable(),
  runId: z.string(),
  /** Null when every thread of the loop is deleted. */
  snapshot: loopSnapshotSchema.nullable(),
  /** The actions that waited when the run read the loop. */
  waitingActions: z.array(
    z.object({ id: z.string(), updatedAt: z.coerce.date() })
  ),
});

type Db = ServerDB<typeof schema>;

/** Long enough for the queue's own retries to finish first. */
const SWEEP_AFTER_MS = 5 * 60_000;
const SWEEP_WINDOW_MS = 24 * 3_600_000;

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
          execution: null,
          id: runId,
          loopId,
          nextSteps: null,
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
 * Somebody can decide about an action while the run is deciding, send it or edit
 * it. The save is then refused, and the retry decides with the loop as it is now.
 * An edit only matters to a run that would replace it, or make something depend on
 * what it said.
 */
const requireSameActions = async (
  trx: Db,
  {
    actions,
    loopId,
    waitingActions,
  }: Pick<
    z.infer<typeof finishLoopRunInputSchema>,
    "actions" | "waitingActions"
  > & { loopId: string }
): Promise<void> => {
  const waiting = await readWaitingActions(trx, loopId);
  const seen = new Map(
    waitingActions.map(({ id, updatedAt }) => [id, updatedAt.getTime()])
  );
  const countedOn = new Set(
    actions.flatMap((action) => [
      ...(action.outcome === "updated" || action.outcome === "withdrawn"
        ? [action.actionId]
        : []),
      ...("dependsOnActionIds" in action ? action.dependsOnActionIds : []),
    ])
  );
  if (
    waiting.length !== seen.size ||
    waiting.some(
      ({ id, sendAt, updatedAt }) =>
        !seen.has(id) ||
        (countedOn.has(id) && (sendAt || seen.get(id) !== updatedAt.getTime()))
    )
  ) {
    throw errors.conflict(
      "LOOP_ACTION_CHANGED",
      "Somebody decided about an action during the run"
    );
  }
};

/** Since when something waits that no finished run has looked at. */
const pendingSince = async (trx: Db, loopId: string): Promise<Date | null> => {
  const events = await trx.loopEvent.where({ loopId, loopRunId: null }).get();
  const [first] = events
    .map(({ createdAt }) => createdAt)
    .toSorted((a, b) => a.getTime() - b.getTime());
  return first ?? null;
};

const applyActionOutcome = async (
  trx: Db,
  action: LoopActionOutcome,
  { loopId, organizationId }: { loopId: string; organizationId: string }
): Promise<void> => {
  const { actionId: id, change, outcome, reason } = action;
  const updatedAt = new Date();
  switch (outcome) {
    case "proposed": {
      await trx.loopAction.insert({
        change,
        createdAt: updatedAt,
        createdByUserId: null,
        decidedByUserId: null,
        dependsOnActionIds: action.dependsOnActionIds,
        editedAt: null,
        editedByUserId: null,
        id,
        loopId,
        messageId: null,
        organizationId,
        reason,
        sendAt: null,
        status: "waiting",
        updatedAt,
      });
      break;
    }
    case "updated": {
      await trx.loopAction.update(id, {
        change,
        dependsOnActionIds: action.dependsOnActionIds,
        reason,
        updatedAt,
      });
      break;
    }
    case "withdrawn": {
      await trx.loopAction.update(id, { status: "withdrawn", updatedAt });
      // That a reply would have closed the loop is no news by itself.
      if (isLoopReply(change)) {
        await recordLoopHistory(
          trx,
          { loopId, organizationId },
          { actionId: id, change, reason, type: "action_withdrawn" }
        );
      }
      break;
    }
    default: {
      // `kept` and `still_rejected` leave the action as it is.
      break;
    }
  }
};

/**
 * Saves what a run believes and proposes, and executes what may be executed, all
 * at once. Holds the loop, so nobody decides about its actions meanwhile.
 */
export const runFinishLoopRun = async (
  db: Db,
  {
    actions,
    nextSteps,
    runId,
    snapshot,
    waitingActions,
  }: z.infer<typeof finishLoopRunInputSchema>
): Promise<{ outcome: "already_finished" | "finished" }> => {
  const run = await db.loopRun.one(runId).get();
  if (!run) {
    throw errors.notFound("loop run", { id: runId });
  }
  const { loopId } = run;
  let execution: LoopActionExecution[] = [];
  const result = await withLockedLoop(loopId, async (trx) => {
    const current = await trx.loopRun.one(runId).get();
    if (current?.completedAt) {
      return { outcome: "already_finished" as const };
    }
    await requireSameActions(trx, { actions, loopId, waitingActions });
    for (const action of actions) {
      await applyActionOutcome(trx, action, run);
    }
    // First, because the action gates look at what no finished run has seen.
    await trx.loopRun.update(runId, {
      actions,
      completedAt: new Date(),
      nextSteps,
      snapshot,
    });
    // Nothing to act on while every thread of the loop is deleted.
    execution = snapshot
      ? await executeWaitingActions(
          trx,
          run,
          new Set(
            actions.flatMap(({ actionId, outcome }) =>
              outcome === "proposed" ? actionId : []
            )
          )
        )
      : [];
    await trx.loopRun.update(runId, { execution });
    await trx.loop.update(loopId, {
      pendingSince: await pendingSince(trx, loopId),
    });
    return { outcome: "finished" as const };
  });
  await queueRepliedThreads(db, execution);
  return result;
};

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
