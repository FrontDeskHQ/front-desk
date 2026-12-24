import { api } from "../lib/api";
import { indexConcerns } from "../lib/concern-index";
import { findLoops } from "./find-loops";
import { workThread } from "./work-thread";

/**
 * One run of the thread pipeline: covers every message on the thread that no
 * saved run has. Nothing is saved until the end, so a run that fails or is cut
 * short is simply done again.
 */
export const runThreadPipeline = async (threadId: string) => {
  const startedAt = new Date();
  const thread = await api.query.threadRun.next({ threadId });
  if (thread.outcome === "skipped") {
    return thread;
  }

  const { messageIds, number } = thread;
  const { concernChanges, placements, rejected, toIndex } = await workThread(
    thread,
    findLoops
  );

  // Before saving: a vector without a concern is ignored by search, but a
  // concern without a vector could never be found.
  await indexConcerns(toIndex);
  const { outcome } = await api.mutate.threadRun.save({
    concernChanges,
    messageIds,
    number,
    placements,
    startedAt,
    threadId,
  });
  if (outcome === "already_saved") {
    // This run may have seen messages the saved one didn't, so the job retries.
    throw new Error(`Another worker saved run ${number} first`);
  }
  return {
    concernsChanged: concernChanges.length,
    concernsPlaced: placements.length,
    messageIds,
    number,
    outcome,
    rejected,
  };
};
