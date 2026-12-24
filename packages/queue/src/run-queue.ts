import { Queue } from "bullmq";
import type Redis from "ioredis";

/** BullMQ priorities: lower runs first, so live work is never held up. */
const PRIORITIES = { import: 10, live: 1, sweep: 20 } as const;
export type RunPriority = keyof typeof PRIORITIES;

export type RunQueue<Data> = Queue<Data, void, string, Data, void, string>;

const QUIET_PERIOD_MS = 2000;
/** Longer than the quiet period, so the deduplication key expires first. */
const START_DELAY_MS = QUIET_PERIOD_MS + 500;

export const createRunQueue = <Data>(
  name: string,
  connection: Redis
): RunQueue<Data> =>
  new Queue(name, {
    connection,
    defaultJobOptions: {
      attempts: 5,
      backoff: { delay: 5000, type: "exponential" },
      removeOnComplete: { age: 24 * 3600, count: 100 },
      removeOnFail: { count: 1000 },
    },
  });

/** Queues a run for `id`. One that is already waiting covers this one too. */
export const addRunJob = async <Data>(
  queue: RunQueue<Data>,
  id: string,
  data: Data,
  priority: RunPriority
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
  const job = await queue.add(queue.name, data, {
    ...options,
    deduplication: {
      extend: replacesWaitingJob,
      id,
      replace: replacesWaitingJob,
      ttl: QUIET_PERIOD_MS,
    },
  });
  // With clock skew or a slow Redis the previous job can start while its key is
  // still there. BullMQ then drops this add and returns that job, which may
  // already have read its work. An extra job finds nothing new and is free.
  // "unknown" means a job added at the same moment replaced this one.
  const state = await job.getState();
  if (state !== "delayed" && state !== "unknown") {
    await queue.add(queue.name, data, options);
  }
};
