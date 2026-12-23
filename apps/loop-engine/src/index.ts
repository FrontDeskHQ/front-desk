import { createQueueRedisConnection } from "@workspace/queue/connection";
import {
  flushSharedLogger,
  initSharedLogger,
  log,
} from "@workspace/utils/logging";

import { createThreadRunWorker } from "./thread-pipeline/worker";

initSharedLogger({
  environment: process.env.NODE_ENV,
  service: "loop-engine",
});

const redis = createQueueRedisConnection();
if (!redis) {
  throw new Error("Redis is not configured for the loop engine");
}

const threadRunWorker = createThreadRunWorker(redis);
log.info({ action: "loop_engine.started" });

let stopping = false;
const shutdown = async () => {
  if (stopping) {
    return;
  }
  stopping = true;
  // Waits for the runs in progress.
  await threadRunWorker.close();
  await redis.quit();
  await flushSharedLogger();
  process.exit(0);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
