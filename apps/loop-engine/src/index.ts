import { createQueueRedisConnection } from "@workspace/queue/connection";
import { createThreadRunQueue } from "@workspace/queue/thread-run";
import {
  flushSharedLogger,
  initSharedLogger,
  log,
} from "@workspace/utils/logging";

import { ensureConcernIndex } from "./lib/concern-index";
import { startSweep } from "./thread-pipeline/sweep";
import { createThreadRunWorker } from "./thread-pipeline/worker";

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
const threadRunWorker = createThreadRunWorker(redis, threadRunQueue);
const stopSweep = startSweep(threadRunQueue);
log.info({ action: "loop_engine.started" });

let stopping = false;
const shutdown = async () => {
  if (stopping) {
    return;
  }
  stopping = true;
  stopSweep();
  // Waits for the runs in progress.
  await threadRunWorker.close();
  await threadRunQueue.close();
  await redis.quit();
  await flushSharedLogger().catch((error: unknown) => {
    process.stderr.write(`Log flush failed on shutdown: ${String(error)}\n`);
  });
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
