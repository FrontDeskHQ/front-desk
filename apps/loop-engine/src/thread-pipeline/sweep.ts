import { addThreadRunJob } from "@workspace/queue/thread-run";
import type { ThreadRunQueue } from "@workspace/queue/thread-run";
import { log } from "@workspace/utils/logging";

import { api } from "../lib/api";

/** Queues threads whose messages never got a run. */
export const sweepThreads = async (queue: ThreadRunQueue): Promise<void> => {
  const { threadIds } = await api.query.threadRun.uncoveredThreads({});
  for (const threadId of threadIds) {
    await addThreadRunJob(queue, threadId, "sweep");
  }
  if (threadIds.length > 0) {
    log.warn({ action: "loop_engine.uncovered_threads_queued", threadIds });
  }
};
