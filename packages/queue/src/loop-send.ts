import { Queue } from "bullmq";
import type Redis from "ioredis";
import { z } from "zod";

export const LOOP_SEND_QUEUE = "loop-send";

/** Carries only the loop: what is due to be sent is read from it. */
export const loopSendJobSchema = z.object({ loopId: z.string().min(1) });
export type LoopSendJobData = z.infer<typeof loopSendJobSchema>;
export type LoopSendQueue = Queue<LoopSendJobData, void, string>;

export const createLoopSendQueue = (connection: Redis): LoopSendQueue =>
  new Queue(LOOP_SEND_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { delay: 1000, type: "exponential" },
      removeOnComplete: true,
      removeOnFail: { count: 500 },
    },
  });

/** Sends what is due on the loop at this time. */
export const addLoopSendJob = async (
  queue: LoopSendQueue,
  loopId: string,
  sendAt: Date
): Promise<void> => {
  await queue.add(
    "send",
    { loopId },
    { delay: Math.max(0, sendAt.getTime() - Date.now()) }
  );
};
