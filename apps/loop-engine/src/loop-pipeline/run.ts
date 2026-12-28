import type {
  LoopActionOutcome,
  LoopEvent,
  LoopNextSteps,
  LoopSnapshot,
} from "@workspace/schemas/loops";
import { log } from "@workspace/utils/logging";

import { api } from "../lib/api";
import { buildSnapshot } from "./build-snapshot";
import type { Loop } from "./describe-loop";
import { findRelated } from "./find-related";
import { readLinkedWork } from "./linked-work";
import type { LinkedWork } from "./linked-work";
import { proposeActions } from "./propose-actions";
import { proposeNextSteps } from "./propose-next-steps";
import { readDocsPages } from "./read-docs-pages";
import { askOf, writeCard } from "./write-card";

/**
 * The snapshot and propose blocks. Neither changes anything on the loop: the
 * execute block runs in the API, where nobody can change the loop meanwhile.
 */
const workLoop = async (
  loop: Loop,
  { events, runId }: { events: LoopEvent[]; runId: string }
): Promise<{
  actions: LoopActionOutcome[];
  linkedWork: LinkedWork[];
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
    linkedWork,
    nextSteps: next.nextSteps,
    snapshot,
  };
};

/**
 * Writes the card after the execute block, because only then is it known what
 * the Agent did itself and what waits for the owner. The run is done by now, so
 * a card that can't be written doesn't fail it: the feed shows the plain facts.
 */
const updateCard = async (
  loopId: string,
  context: Omit<Parameters<typeof writeCard>[1], "loop">
): Promise<void> => {
  try {
    const loop = await api.query.loop.read({ loopId });
    const ask = askOf(loop);
    if (ask) {
      const card = await writeCard(ask, { ...context, loop });
      await api.mutate.loop.saveCard({ card, loopId });
    }
  } catch (error) {
    log.error({
      action: "loop_engine.card_failed",
      error: error instanceof Error ? error.message : String(error),
      loopId,
    });
  }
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
  const { linkedWork, ...work } =
    loop.concerns.length > 0
      ? await workLoop(loop, { events, runId })
      : { actions: [], linkedWork: [], nextSteps: null, snapshot: null };
  await api.mutate.loopRun.finish({
    runId,
    waitingActions: loop.actions
      .filter(({ status }) => status === "waiting")
      .map(({ id, updatedAt }) => ({ id, updatedAt: new Date(updatedAt) })),
    ...work,
  });
  await updateCard(loopId, { events, linkedWork, nextSteps: work.nextSteps });
  // Newer events may have queued this very job, so nothing else would run them.
  return run.resumed ? { ...run, next: await runLoopPipeline(loopId) } : run;
};
