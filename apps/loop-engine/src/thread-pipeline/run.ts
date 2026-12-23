import { api } from "../lib/api";

export type ThreadRunOutcome = Awaited<
  ReturnType<typeof api.mutate.threadRun.start>
>;

/**
 * One run of the thread pipeline: covers every message on the thread that no
 * completed run has. The caller must hold the thread's lease.
 */
export const runThreadPipeline = async (
  threadId: string,
  { willRetry }: { willRetry: boolean }
): Promise<ThreadRunOutcome> => {
  const run = await api.mutate.threadRun.start({ threadId });
  if (run.outcome === "skipped") {
    return run;
  }

  const { attempt, runId } = run;
  try {
    await api.mutate.threadRun.complete({ attempt, runId });
    return run;
  } catch (error) {
    // If this can't be recorded either, recovery picks the run up later.
    await api.mutate.threadRun
      .fail({
        attempt,
        error: error instanceof Error ? error.message : String(error),
        runId,
        willRetry,
      })
      .catch(() => {});
    throw error;
  }
};
