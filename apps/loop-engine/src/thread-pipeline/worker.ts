import {
  THREAD_RUN_QUEUE,
  threadRunJobSchema,
} from "@workspace/queue/thread-run";
import type {
  ThreadRunJobData,
  ThreadRunQueue,
} from "@workspace/queue/thread-run";
import { createLogger, log } from "@workspace/utils/logging";
import { DelayedError, Worker } from "bullmq";
import type { Job } from "bullmq";
import type Redis from "ioredis";

import { withLease } from "../lib/lease";
import { runThreadPipeline } from "./run";

const CONCURRENCY = 3;
const BUSY_RETRY_MS = 2000;

const handleJob = async (
  redis: Redis,
  job: Job<ThreadRunJobData>,
  token?: string
): Promise<void> => {
  const { threadId } = threadRunJobSchema.parse(job.data);
  const requestLog = createLogger({
    action: "loop_engine.thread_run",
    job: { attempt: job.attemptsMade + 1, id: job.id },
    threadId,
  });
  // Saving is safe without the lease; it only spares doing a run twice.
  const result = await withLease(
    redis,
    `frontdesk:thread-run:${threadId}`,
    () => runThreadPipeline(threadId)
  );
  if (!result.held) {
    await job.moveToDelayed(Date.now() + BUSY_RETRY_MS, token);
    throw new DelayedError();
  }
  requestLog.set({ run: result.value });
  requestLog.emit({ status: 200 });
};

export const createThreadRunWorker = (
  redis: Redis,
  queue: ThreadRunQueue
): Worker<ThreadRunJobData> => {
  const worker = new Worker<ThreadRunJobData>(
    THREAD_RUN_QUEUE,
    (job, token) => handleJob(redis, job, token),
    { concurrency: CONCURRENCY, connection: redis }
  );
  // Only finished runs are stored, so the logs are the one record of a failure.
  worker.on("failed", (job, error) => {
    log.error({
      action: "loop_engine.thread_run_failed",
      error: { message: error.message, name: error.name, stack: error.stack },
      job: {
        attempt: job?.attemptsMade,
        id: job?.id,
        willRetry: job ? job.finishedOn === undefined : undefined,
      },
      threadId: job?.data?.threadId,
    });
  });
  // The engine died during the run, so no error was ever thrown.
  worker.on("stalled", async (jobId) => {
    const job = await queue.getJob(jobId).catch(() => undefined);
    log.error({
      action: "loop_engine.thread_run_interrupted",
      job: { id: jobId },
      threadId: job?.data.threadId,
    });
  });
  // Without a listener BullMQ's connection errors would crash the process.
  worker.on("error", (error) => {
    log.error({
      action: "loop_engine.queue_error",
      error: error.message,
      queue: THREAD_RUN_QUEUE,
    });
  });
  return worker;
};
