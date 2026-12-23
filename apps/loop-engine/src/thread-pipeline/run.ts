import { api } from "../lib/api";

/**
 * One run of the thread pipeline: covers every message on the thread that no
 * saved run has. Nothing is written until the end, so a run that fails or is
 * cut short leaves nothing behind and is simply done again.
 */
export const runThreadPipeline = async (threadId: string) => {
  const startedAt = new Date();
  const next = await api.query.threadRun.next({ threadId });
  if (next.outcome === "skipped") {
    return next;
  }

  const { messageIds, number } = next;
  const { outcome } = await api.mutate.threadRun.save({
    messageIds,
    number,
    startedAt,
    threadId,
  });
  if (outcome === "already_saved") {
    // This run may have seen messages the saved one didn't, so the job retries.
    throw new Error(`Another worker saved run ${number} first`);
  }
  return { messageIds, number, outcome };
};
