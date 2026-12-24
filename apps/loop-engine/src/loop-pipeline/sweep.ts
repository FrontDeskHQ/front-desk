import { addLoopRunJob } from "@workspace/queue/loop-run";
import type { LoopRunQueue } from "@workspace/queue/loop-run";
import { log } from "@workspace/utils/logging";

import { api } from "../lib/api";

/** Queues loops whose events never got a run, or whose run never finished. */
export const sweepLoops = async (queue: LoopRunQueue): Promise<void> => {
  const { loopIds } = await api.query.loopRun.stalledLoops({});
  for (const loopId of loopIds) {
    await addLoopRunJob(queue, loopId, "sweep");
  }
  if (loopIds.length > 0) {
    log.warn({ action: "loop_engine.stalled_loops_queued", loopIds });
  }
};
