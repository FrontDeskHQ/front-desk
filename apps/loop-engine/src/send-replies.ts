import {
  addLoopSendJob,
  LOOP_SEND_QUEUE,
  loopSendJobSchema,
} from "@workspace/queue/loop-send";
import type {
  LoopSendJobData,
  LoopSendQueue,
} from "@workspace/queue/loop-send";
import { log } from "@workspace/utils/logging";
import { Worker } from "bullmq";
import type Redis from "ioredis";

import { api } from "./lib/api";

const sendDue = async (loopId: string, queue: LoopSendQueue): Promise<void> => {
  const { nextAt, sent } = await api.mutate.loop.sendDue({ loopId });
  log.info({ action: "loop_engine.replies_sent", loopId, sent });
  if (nextAt) {
    await addLoopSendJob(queue, loopId, new Date(nextAt));
  }
};

/** Sends the replies people sent, once they can't be stopped any more. */
export const createSendWorker = (
  redis: Redis,
  queue: LoopSendQueue
): Worker<LoopSendJobData> => {
  const worker = new Worker<LoopSendJobData>(
    LOOP_SEND_QUEUE,
    ({ data }) => sendDue(loopSendJobSchema.parse(data).loopId, queue),
    { concurrency: 10, connection: redis }
  );
  worker.on("failed", (job, error) => {
    log.error({
      action: "loop_engine.send_failed",
      attempt: job?.attemptsMade,
      error: error.message,
      ...job?.data,
    });
  });
  // Without a listener BullMQ's connection errors would crash the process.
  worker.on("error", (error) => {
    log.error({
      action: "loop_engine.queue_error",
      error: error.message,
      queue: LOOP_SEND_QUEUE,
    });
  });
  return worker;
};

/** Sends what is overdue because its job was lost. */
export const sweepSends = async (queue: LoopSendQueue): Promise<void> => {
  const { loopIds } = await api.query.loop.overdueSends();
  for (const loopId of loopIds) {
    await addLoopSendJob(queue, loopId, new Date());
  }
  if (loopIds.length > 0) {
    log.warn({ action: "loop_engine.overdue_sends_queued", loopIds });
  }
};
