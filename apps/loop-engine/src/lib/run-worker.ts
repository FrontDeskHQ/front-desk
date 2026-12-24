import type { RunQueue } from "@workspace/queue/run-queue";
import { createLogger, log } from "@workspace/utils/logging";
import { DelayedError, Worker } from "bullmq";
import type { Job } from "bullmq";
import type Redis from "ioredis";
import type { z } from "zod";

import { withLease } from "./lease";

const CONCURRENCY = 3;
const BUSY_RETRY_MS = 2000;

interface RunWorkerOptions<Data extends object> {
  /** The thread or loop a job is about. It has one run at a time. */
  idOf: (data: Data) => string;
  /** Names the pipeline's log lines, such as `thread_run`. */
  name: string;
  queue: RunQueue<Data>;
  redis: Redis;
  run: (id: string) => Promise<unknown>;
  schema: z.ZodType<Data>;
}

/** Works a pipeline's queue, one run at a time for each thread or loop. */
export const createRunWorker = <Data extends object>({
  idOf,
  name,
  queue,
  redis,
  run,
  schema,
}: RunWorkerOptions<Data>): Worker<Data> => {
  const action = `loop_engine.${name}`;

  const handleJob = async (job: Job<Data>, token?: string): Promise<void> => {
    const data = schema.parse(job.data);
    const id = idOf(data);
    const requestLog = createLogger({
      action,
      job: { attempt: job.attemptsMade + 1, id: job.id },
      ...data,
    });
    const result = await withLease(redis, `frontdesk:${queue.name}:${id}`, () =>
      run(id)
    );
    if (!result.held) {
      await job.moveToDelayed(Date.now() + BUSY_RETRY_MS, token);
      throw new DelayedError();
    }
    requestLog.set({ run: result.value });
    requestLog.emit({ status: 200 });
  };

  const worker = new Worker<Data>(queue.name, handleJob, {
    concurrency: CONCURRENCY,
    connection: redis,
  });
  // Run records don't keep errors, so the logs are the one record of a failure.
  worker.on("failed", (job, error) => {
    log.error({
      action: `${action}_failed`,
      error: { message: error.message, name: error.name, stack: error.stack },
      job: {
        attempt: job?.attemptsMade,
        id: job?.id,
        willRetry: job ? job.finishedOn === undefined : undefined,
      },
      ...job?.data,
    });
  });
  // The engine died during the run, so no error was ever thrown.
  worker.on("stalled", async (jobId) => {
    const job = await queue.getJob(jobId).catch(() => undefined);
    log.error({
      action: `${action}_interrupted`,
      job: { id: jobId },
      ...job?.data,
    });
  });
  // Without a listener BullMQ's connection errors would crash the process.
  worker.on("error", (error) => {
    log.error({
      action: "loop_engine.queue_error",
      error: error.message,
      queue: queue.name,
    });
  });
  return worker;
};
