import { Queue } from "bullmq";
import type Redis from "ioredis";
import { z } from "zod";

export const THREAD_RUN_QUEUE = "thread-run";

/**
 * Carries only the thread: the run looks up which messages it has to cover, so
 * a job can be repeated, merged or retried without losing one.
 */
export const threadRunJobSchema = z.object({ threadId: z.string().min(1) });
export type ThreadRunJobData = z.infer<typeof threadRunJobSchema>;
export type ThreadRunQueue = Queue<ThreadRunJobData>;

/** BullMQ priorities: lower runs first, so an import never delays live threads. */
const PRIORITIES = { import: 10, live: 1 } as const;
export type ThreadRunPriority = keyof typeof PRIORITIES;

const QUIET_PERIOD_MS = 2000;
/**
 * Slightly longer than the quiet period, so the deduplication key is gone
 * before the job can start. A message that arrives after the start then always
 * gets a job of its own.
 */
const START_DELAY_MS = QUIET_PERIOD_MS + 500;

export const createThreadRunQueue = (connection: Redis): ThreadRunQueue =>
  new Queue<ThreadRunJobData>(THREAD_RUN_QUEUE, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { delay: 5000, type: "exponential" },
      removeOnComplete: { age: 24 * 3600, count: 100 },
      removeOnFail: { count: 1000 },
    },
  });

export const addThreadRunJob = async (
  queue: ThreadRunQueue,
  threadId: string,
  priority: ThreadRunPriority
): Promise<void> => {
  await queue.add(
    THREAD_RUN_QUEUE,
    { threadId },
    {
      deduplication: {
        extend: true,
        id: threadId,
        replace: true,
        ttl: QUIET_PERIOD_MS,
      },
      delay: START_DELAY_MS,
      priority: PRIORITIES[priority],
    }
  );
};
