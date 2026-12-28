import type {
  LoopActionOutcome,
  LoopEvent,
  LoopNextSteps,
  LoopSnapshot,
} from "@workspace/schemas/loops";

import { api } from "../lib/api";
import { buildSnapshot } from "./build-snapshot";
import type { Loop } from "./describe-loop";
import { findRelated } from "./find-related";
import { readLinkedWork } from "./linked-work";
import { proposeActions } from "./propose-actions";
import { proposeNextSteps } from "./propose-next-steps";
import { readDocsPages } from "./read-docs-pages";

/**
 * The snapshot and propose blocks. Neither changes anything on the loop: the
 * execute block runs in the API, where nobody can change the loop meanwhile.
 */
const workLoop = async (
  loop: Loop,
  { events, runId }: { events: LoopEvent[]; runId: string }
): Promise<{
  actions: LoopActionOutcome[];
  nextSteps: LoopNextSteps;
  snapshot: LoopSnapshot;
}> => {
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
  const evidence = { events, linkedWork, loop, runId, snapshot };
  const [records, next] = await Promise.all([
    proposeActions(evidence),
    proposeNextSteps({
      ...evidence,
      readPages: () => readDocsPages(related.docs, loop),
    }),
  ]);
  return {
    actions: [...records, ...next.actions],
    nextSteps: next.nextSteps,
    snapshot,
  };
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
      : { actions: [], nextSteps: null, snapshot: null };
  await api.mutate.loopRun.finish({
    runId,
    waitingActions: loop.actions
      .filter(({ status }) => status === "waiting")
      .map(({ id, updatedAt }) => ({ id, updatedAt: new Date(updatedAt) })),
    ...work,
  });
  // Newer events may have queued this very job, so nothing else would run them.
  return run.resumed ? { ...run, next: await runLoopPipeline(loopId) } : run;
};
