import { api } from "../lib/api";

/**
 * One run of the loop pipeline (ADR 0027). A run that is cut short is resumed
 * with the same events, so its blocks have to be safe to do again.
 */
export const runLoopPipeline = async (loopId: string): Promise<object> => {
  const run = await api.mutate.loopRun.start({ loopId });
  if (run.outcome === "skipped") {
    return run;
  }
  // TODO(FRO-285): build the snapshot here, then propose and execute.
  await api.mutate.loopRun.finish({ runId: run.runId });
  // Newer events may have queued this very job, so nothing else would run them.
  return run.resumed ? { ...run, next: await runLoopPipeline(loopId) } : run;
};
