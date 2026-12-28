import { createQueueRedisConnection } from "@workspace/queue/connection";
import {
  createLoopRunQueue,
  loopRunJobSchema,
} from "@workspace/queue/loop-run";
import { createLoopSendQueue } from "@workspace/queue/loop-send";
import {
  createThreadRunQueue,
  threadRunJobSchema,
} from "@workspace/queue/thread-run";
import {
  flushSharedLogger,
  initSharedLogger,
  log,
} from "@workspace/utils/logging";

import { ensureConcernIndex } from "./lib/concern-index";
import { createRunWorker } from "./lib/run-worker";
import { startSweep } from "./lib/sweep";
import { runLoopPipeline } from "./loop-pipeline/run";
import { sweepLoops } from "./loop-pipeline/sweep";
import { createSendWorker, sweepSends } from "./send-replies";
import { runThreadPipeline } from "./thread-pipeline/run";
import { sweepThreads } from "./thread-pipeline/sweep";

initSharedLogger({
  environment: process.env.NODE_ENV,
  service: "loop-engine",
});

const redis = createQueueRedisConnection();
if (!redis) {
  throw new Error("Redis is not configured for the loop engine");
}

if (!process.env.RESPAN_API_KEY) {
  throw new Error("RESPAN_API_KEY is required");
}

await ensureConcernIndex();

const threadRunQueue = createThreadRunQueue(redis);
const threadRunWorker = createRunWorker({
  idOf: ({ threadId }) => threadId,
  name: "thread_run",
  queue: threadRunQueue,
  redis,
  run: runThreadPipeline,
  schema: threadRunJobSchema,
});
const loopRunQueue = createLoopRunQueue(redis);
const loopRunWorker = createRunWorker({
  idOf: ({ loopId }) => loopId,
  name: "loop_run",
  queue: loopRunQueue,
  redis,
  run: runLoopPipeline,
  schema: loopRunJobSchema,
});
const loopSendQueue = createLoopSendQueue(redis);
const loopSendWorker = createSendWorker(redis, loopSendQueue);
const stopThreadSweep = startSweep(() => sweepThreads(threadRunQueue));
const stopLoopSweep = startSweep(() => sweepLoops(loopRunQueue));
const stopSendSweep = startSweep(() => sweepSends(loopSendQueue));
log.info({ action: "loop_engine.started" });

let stopping = false;
const shutdown = async () => {
  if (stopping) {
    return;
  }
  stopping = true;
  stopThreadSweep();
  stopLoopSweep();
  stopSendSweep();
  // Waits for the runs in progress.
  await Promise.all([
    threadRunWorker.close(),
    loopRunWorker.close(),
    loopSendWorker.close(),
  ]);
  await Promise.all([
    threadRunQueue.close(),
    loopRunQueue.close(),
    loopSendQueue.close(),
  ]);
  await redis.quit();
  await flushSharedLogger().catch((error: unknown) => {
    process.stderr.write(`Log flush failed on shutdown: ${String(error)}\n`);
  });
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
