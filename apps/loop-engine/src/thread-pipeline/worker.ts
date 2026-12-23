import {
  THREAD_RUN_QUEUE,
  threadRunJobSchema,
} from "@workspace/queue/thread-run";
import type { ThreadRunJobData } from "@workspace/queue/thread-run";
import { createLogger, log } from "@workspace/utils/logging";
import { DelayedError, Worker } from "bullmq";
import type { Job } from "bullmq";
import type Redis from "ioredis";

import { withLease } from "../lib/lease";
import { RunNotStartedError, runThreadPipeline } from "./run";

const CONCURRENCY = 3;
const BUSY_RETRY_MS = 2000;
const NOT_STARTED_RETRY_MS = 15_000;
const NOT_STARTED_GIVE_UP_MS = 24 * 3_600_000;

const handleJob = async (
  redis: Redis,
  job: Job<ThreadRunJobData>,
  token?: string
): Promise<void> => {
  const attempt = job.attemptsMade + 1;
  const willRetry = attempt < (job.opts.attempts ?? 1);
  const requestLog = createLogger({
    action: "loop_engine.thread_run",
    job: { attempt, id: job.id },
  });
  let status = 200;

  try {
    const { threadId } = threadRunJobSchema.parse(job.data);
    requestLog.set({ threadId });
    const result = await withLease(
      redis,
      `frontdesk:thread-run:${threadId}`,
      () => runThreadPipeline(threadId, { willRetry })
    );
    if (!result.held) {
      requestLog.set({ outcome: "thread_busy" });
      await job.moveToDelayed(Date.now() + BUSY_RETRY_MS, token);
      throw new DelayedError();
    }
    requestLog.set({ run: result.value });
  } catch (error) {
    if (!(error instanceof DelayedError)) {
      status = 500;
      requestLog.error(error instanceof Error ? error : String(error), {
        willRetry,
      });
    }
    // Until a run is open, this job is the only record of these messages. It
    // waits out an outage or a bad deploy instead of using up its attempts.
    if (
      error instanceof RunNotStartedError &&
      Date.now() - job.timestamp < NOT_STARTED_GIVE_UP_MS
    ) {
      await job.moveToDelayed(Date.now() + NOT_STARTED_RETRY_MS, token);
      throw new DelayedError();
    }
    throw error;
  } finally {
    requestLog.emit({ status });
  }
};

export const createThreadRunWorker = (
  redis: Redis
): Worker<ThreadRunJobData> => {
  const worker = new Worker<ThreadRunJobData>(
    THREAD_RUN_QUEUE,
    (job, token) => handleJob(redis, job, token),
    { concurrency: CONCURRENCY, connection: redis }
  );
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
