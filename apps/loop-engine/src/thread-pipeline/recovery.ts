import { addThreadRunJob } from "@workspace/queue/thread-run";
import type { ThreadRunQueue } from "@workspace/queue/thread-run";
import { log } from "@workspace/utils/logging";

import { api } from "../lib/api";

const INTERVAL_MS = 60_000;

const recover = async (queue: ThreadRunQueue): Promise<void> => {
  try {
    const { threadIds } = await api.mutate.threadRun.recover({});
    for (const threadId of threadIds) {
      await addThreadRunJob(queue, threadId, "live");
    }
    if (threadIds.length > 0) {
      log.info({ action: "loop_engine.runs_recovered", threadIds });
    }
  } catch (error) {
    log.error({
      action: "loop_engine.recovery_failed",
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

/** Queues runs that lost their job again: now, then a minute after each scan. */
export const startRecovery = (queue: ThreadRunQueue): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const scan = async () => {
    await recover(queue);
    if (!stopped) {
      timer = setTimeout(scan, INTERVAL_MS);
    }
  };
  void scan();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
