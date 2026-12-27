import type {
  LoopActionOutcome,
  LoopEvent,
  LoopSnapshot,
} from "@workspace/schemas/loops";

import { api } from "../lib/api";
import { buildSnapshot } from "./build-snapshot";
import type { Loop } from "./describe-loop";
import { findRelated } from "./find-related";
import { readLinkedWork } from "./linked-work";
import { proposeActions } from "./propose-actions";

/**
 * The snapshot and propose blocks. Neither changes anything on the loop: the
 * execute block runs in the API, where nobody can change the loop meanwhile.
 */
const workLoop = async (
  loop: Loop,
  { events, runId }: { events: LoopEvent[]; runId: string }
): Promise<{ actions: LoopActionOutcome[]; snapshot: LoopSnapshot }> => {
  const [linkedWork, related] = await Promise.all([
    readLinkedWork(loop),
    findRelated(loop),
  ]);
  const now = new Date();
  const snapshot = await buildSnapshot({
    events,
    linkedWork,
    loop,
    now,
    related,
  });
  const actions = await proposeActions({
    events,
    linkedWork,
    loop,
    runId,
    snapshot,
  });
  return { actions, snapshot };
};

/**
 * One run of the loop pipeline (ADR 0027). A run that is cut short is resumed
 * with the same events, so its blocks have to be safe to do again.
 */
export const runLoopPipeline = async (loopId: string): Promise<object> => {
  const run = await api.mutate.loopRun.start({ loopId });
  if (run.outcome === "skipped") {
    return run;
  }
  const loop = await api.query.loop.read({ loopId });
  const { events, runId } = run;
  const work =
    loop.concerns.length > 0
      ? await workLoop(loop, { events, runId })
      : { actions: [], snapshot: null };
  await api.mutate.loopRun.finish({
    runId,
    waitingActionIds: loop.actions
      .filter(({ status }) => status === "waiting")
      .map(({ id }) => id),
    ...work,
  });
  // Newer events may have queued this very job, so nothing else would run them.
  return run.resumed ? { ...run, next: await runLoopPipeline(loopId) } : run;
};
