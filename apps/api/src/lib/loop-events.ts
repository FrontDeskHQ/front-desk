import type { ServerDB } from "@live-state/sync/server";
import type { HumanDecisionEvent, LoopEvent } from "@workspace/schemas/loops";
import { monotonicFactory } from "ulid";

import type { schema } from "../live-state/schema";
import { enqueueLoopRun } from "./queue";

type Db = ServerDB<typeof schema>;

/** A run reads its events in the order of their ids. */
const nextId = monotonicFactory();

/**
 * Leaves an event for the loop's next run. Call it in a transaction that holds
 * the loop and makes the event true, and `wakeLoop` once that has committed.
 */
export const recordLoopEvent = async (
  trx: Db,
  {
    event,
    loopId,
    organizationId,
  }: { event: LoopEvent; loopId: string; organizationId: string }
): Promise<void> => {
  const createdAt = new Date();
  await trx.loopEvent.insert({
    createdAt,
    event,
    id: nextId().toLowerCase(),
    loopId,
    loopRunId: null,
    organizationId,
  });
  const loop = await trx.loop.one(loopId).get();
  if (!loop?.pendingSince) {
    await trx.loop.update(loopId, { pendingSince: createdAt });
  }
};

/** Has a run look at what somebody decided about a suggestion of the Agent. */
export const recordHumanDecision = (
  trx: Db,
  loop: { loopId: string; organizationId: string },
  decision: Omit<HumanDecisionEvent, "kind">
): Promise<void> =>
  recordLoopEvent(trx, {
    ...loop,
    event: { ...decision, kind: "human_decision" },
  });

/** The sweep covers a job that can't be queued. */
export const wakeLoop = (loopId: string): void => {
  enqueueLoopRun(loopId).catch((error) => {
    console.error(`Failed to queue a run for loop ${loopId}`, error);
  });
};
