import { createQueueRedisConnection } from "@workspace/queue/connection";
import type {
  IssueIndexJobData,
  PrIndexJobData,
} from "@workspace/schemas/signals";
import {
  createLogger,
  flushSharedLogger,
  initSharedLogger,
  log,
} from "@workspace/utils/logging";
import { initializeFeatureFlags } from "api/feature-flag";
import { Worker } from "bullmq";

import { handleCrawlDocumentation } from "./handlers/crawl-documentation";
import { handleIndexIssue } from "./handlers/index-issue";
import { handleIndexPr } from "./handlers/index-pr";
import { emitQueueLifecycle, errorFields } from "./lib/logging";
import { documentationIndex } from "./lib/qdrant/documentation";
import { issueIndex } from "./lib/qdrant/issues";
import { prIndex } from "./lib/qdrant/pull-requests";

const CRAWL_DOCUMENTATION_QUEUE = "crawl-documentation";
const PR_INDEX_QUEUE = "pr-index";
const ISSUE_INDEX_QUEUE = "issue-index";

const parseBooleanEnv = (value: string | undefined): boolean | undefined => {
  if (value === undefined) {
    return undefined;
  }

  return value.toLowerCase() === "true";
};

initSharedLogger({
  enabled: parseBooleanEnv(process.env.LOGGING_ENABLED),
  environment: process.env.NODE_ENV,
  pretty: parseBooleanEnv(process.env.LOGGING_PRETTY),
  service: "worker",
  silent: parseBooleanEnv(process.env.LOGGING_SILENT),
});

const connection = createQueueRedisConnection();
if (!connection) {
  throw new Error("Redis is not configured for the worker");
}

// Workers start with autorun: false; initialize() runs them once the
// collections are ready.

// Create crawl-documentation worker
const crawlDocWorker = new Worker(
  CRAWL_DOCUMENTATION_QUEUE,
  handleCrawlDocumentation,
  {
    autorun: false,
    concurrency: 2,
    connection,
    removeOnComplete: {
      age: 24 * 3600,
      count: 50,
    },
    removeOnFail: {
      count: 500,
    },
  }
);

crawlDocWorker.on("error", (err) => {
  emitQueueLifecycle({
    error: err,
    event: "error",
    operation: "documentation.crawl.worker",
    queue: CRAWL_DOCUMENTATION_QUEUE,
    status: 500,
  });
});

// Create PR embedding index worker (FRO-203). Index-only: keeps the PR vector
// index in step with the mirror.
const prIndexWorker = new Worker<PrIndexJobData>(
  PR_INDEX_QUEUE,
  handleIndexPr,
  {
    autorun: false,
    concurrency: 3,
    connection,
    removeOnComplete: {
      age: 24 * 3600,
      count: 100,
    },
    removeOnFail: {
      count: 500,
    },
  }
);

prIndexWorker.on("error", (err) => {
  emitQueueLifecycle({
    error: err,
    event: "error",
    operation: "pr.index.worker",
    queue: PR_INDEX_QUEUE,
    status: 500,
  });
});

// Create issue embedding index worker (FRO-217). Index-only, like `pr-index`:
// keeps the issue vector index in step with the mirror.
const issueIndexWorker = new Worker<IssueIndexJobData>(
  ISSUE_INDEX_QUEUE,
  handleIndexIssue,
  {
    autorun: false,
    concurrency: 3,
    connection,
    removeOnComplete: {
      age: 24 * 3600,
      count: 100,
    },
    removeOnFail: {
      count: 500,
    },
  }
);

issueIndexWorker.on("error", (err) => {
  emitQueueLifecycle({
    error: err,
    event: "error",
    operation: "issue.index.worker",
    queue: ISSUE_INDEX_QUEUE,
    status: 500,
  });
});

// Initialize and start
const initialize = async () => {
  const requestLog = createLogger({
    action: "worker.startup",
    queues: [CRAWL_DOCUMENTATION_QUEUE, PR_INDEX_QUEUE, ISSUE_INDEX_QUEUE],
  });
  let status = 200;

  try {
    await initializeFeatureFlags();
    requestLog.set({ featureFlags: { initialized: true } });

    // Ensure Qdrant collections exist
    const indexes = [documentationIndex, prIndex, issueIndex];
    const readiness = await Promise.all(
      indexes.map(async (index) => [index.name, await index.ensure()] as const)
    );
    requestLog.set({
      qdrant: { collections: Object.fromEntries(readiness) },
    });
    if (readiness.some(([, ready]) => !ready)) {
      throw new Error(
        "Qdrant collections are not ready; refusing to start workers"
      );
    }

    crawlDocWorker.run();
    prIndexWorker.run();
    issueIndexWorker.run();

    requestLog.set({
      outcome: {
        status: "listening",
        workersStarted: 3,
      },
    });
  } catch (error) {
    status = 500;
    requestLog.error(error instanceof Error ? error : String(error), {
      step: "initialize_worker",
    });
    throw error;
  } finally {
    requestLog.emit({ status });
  }
};

// Graceful shutdown
const handleShutdown = async () => {
  const requestLog = createLogger({
    action: "worker.shutdown",
    queues: [CRAWL_DOCUMENTATION_QUEUE, PR_INDEX_QUEUE, ISSUE_INDEX_QUEUE],
  });
  let status = 200;

  try {
    await Promise.all([
      crawlDocWorker.close(),
      prIndexWorker.close(),
      issueIndexWorker.close(),
    ]);
    await connection.quit();
    requestLog.set({ outcome: { status: "stopped", workersClosed: 3 } });
  } catch (error) {
    status = 500;
    requestLog.error(error instanceof Error ? error : String(error), {
      step: "shutdown_worker",
    });
    requestLog.set({ outcome: { status: "failed" } });
  } finally {
    requestLog.emit({ status });
    try {
      await flushSharedLogger();
    } catch (error) {
      process.stderr.write(
        `[worker.shutdown] log flush failed: ${JSON.stringify(errorFields(error))}\n`
      );
    }
  }
  process.exit(status === 200 ? 0 : 1);
};

process.on("SIGTERM", handleShutdown);
process.on("SIGINT", handleShutdown);

// Start the worker
initialize().catch((error) => {
  log.error({
    action: "worker.fatal",
    event: "initialization_failed",
    error: errorFields(error),
  });
  process.exit(1);
});
