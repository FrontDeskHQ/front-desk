import { api } from "../lib/api";
import { buildSnapshot } from "./build-snapshot";
import { findRelated } from "./find-related";
import { readLinkedWork } from "./linked-work";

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
  const [linkedWork, related] = await Promise.all([
    readLinkedWork(loop),
    findRelated(loop),
  ]);
  const snapshot = await buildSnapshot({
    events: run.events,
    linkedWork,
    loop,
    now: new Date(),
    related,
  });
  await api.mutate.loopRun.finish({ runId: run.runId, snapshot });
  // Newer events may have queued this very job, so nothing else would run them.
  return run.resumed ? { ...run, next: await runLoopPipeline(loopId) } : run;
};
