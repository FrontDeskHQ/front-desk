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

/** BullMQ priorities: lower runs first, so live threads are never held up. */
const PRIORITIES = { import: 10, live: 1, sweep: 20 } as const;
export type ThreadRunPriority = keyof typeof PRIORITIES;

const QUIET_PERIOD_MS = 2000;
/** Longer than the quiet period, so the deduplication key expires first. */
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
  const options = {
    delay: START_DELAY_MS,
    priority: PRIORITIES[priority],
    // The next sweep is the retry.
    ...(priority === "sweep" ? { attempts: 1 } : {}),
  };
  // Only a live job replaces a waiting one; the others join it, so they never
  // take away its priority.
  const replacesWaitingJob = priority === "live";
  const job = await queue.add(
    THREAD_RUN_QUEUE,
    { threadId },
    {
      ...options,
      deduplication: {
        extend: replacesWaitingJob,
        id: threadId,
        replace: replacesWaitingJob,
        ttl: QUIET_PERIOD_MS,
      },
    }
  );
  // With clock skew or a slow Redis the previous job can start while its key is
  // still there. BullMQ then drops this add and returns that job, which may
  // already have read the thread. An extra job finds nothing new and is free.
  // "unknown" means a message sent at the same moment replaced this job.
  const state = await job.getState();
  if (state !== "delayed" && state !== "unknown") {
    await queue.add(THREAD_RUN_QUEUE, { threadId }, options);
  }
};
