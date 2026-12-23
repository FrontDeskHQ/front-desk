import { addThreadRunJob } from "@workspace/queue/thread-run";
import type { ThreadRunQueue } from "@workspace/queue/thread-run";
import { log } from "@workspace/utils/logging";

import { api } from "../lib/api";

const INTERVAL_MS = 10 * 60_000;

const sweep = async (queue: ThreadRunQueue): Promise<void> => {
  try {
    const { threadIds } = await api.query.threadRun.uncoveredThreads({});
    for (const threadId of threadIds) {
      await addThreadRunJob(queue, threadId, "sweep");
    }
    if (threadIds.length > 0) {
      log.warn({ action: "loop_engine.uncovered_threads_queued", threadIds });
    }
  } catch (error) {
    log.error({
      action: "loop_engine.sweep_failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

/**
 * Queues threads whose messages never got a run: now, then ten minutes after
 * each sweep.
 */
export const startSweep = (queue: ThreadRunQueue): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    await sweep(queue);
    if (!stopped) {
      timer = setTimeout(tick, INTERVAL_MS);
    }
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
