import type { ServerDB } from "@live-state/sync/server";
import type { ThreadRunStatus } from "@workspace/schemas/loops";
import { ulid } from "ulid";
import { z } from "zod";

import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import { areWorkerJobsEnabled } from "./feature-flag";

export const startThreadRunInputSchema = z.object({ threadId: z.string() });
const attemptSchema = z.object({ attempt: z.number(), runId: z.string() });
export const completeThreadRunInputSchema = attemptSchema;
export const failThreadRunInputSchema = attemptSchema.extend({
  error: z.string(),
  willRetry: z.boolean(),
});

type Db = ServerDB<typeof schema>;

export type StartThreadRunResult =
  | {
      attempt: number;
      messageIds: string[];
      outcome: "started";
      runId: string;
    }
  | {
      outcome: "skipped";
      reason: "nothing_new" | "thread_not_found" | "workspace_disabled";
    };

const RUNNING: ThreadRunStatus = "running";
const COMPLETED: ThreadRunStatus = "completed";
const FAILED: ThreadRunStatus = "failed";

/** Longer than any run or retry backoff, so an older run has lost its job. */
const ABANDONED_AFTER_MS = 10 * 60_000;
/** A run that keeps getting cut short is taken to be the cause. */
const MAX_ATTEMPTS = 15;

/**
 * Opens a run over every message no completed run has covered yet.
 *
 * A run still marked running was cut short (a crash, or an attempt about to be
 * retried), so it is resumed rather than left behind. The caller must hold the
 * thread: two callers at once would resume the same run.
 */
export const runStartThreadRun = (
  db: Db,
  { threadId }: z.infer<typeof startThreadRunInputSchema>
): Promise<StartThreadRunResult> =>
  db.transaction(async ({ trx }) => {
    const thread = await trx.thread.one(threadId).get();
    if (!thread || thread.deletedAt) {
      return { outcome: "skipped", reason: "thread_not_found" };
    }
    if (!areWorkerJobsEnabled(thread.organizationId)) {
      return { outcome: "skipped", reason: "workspace_disabled" };
    }

    const [messages, runs] = await Promise.all([
      trx.message.where({ threadId }).orderBy("createdAt", "asc").get(),
      trx.threadRun.where({ threadId }).get(),
    ]);
    const covered = new Set(
      runs
        .filter((run) => run.status === COMPLETED)
        .flatMap((run) => run.messageIds)
    );
    const messageIds = messages
      .map((message) => message.id)
      .filter((id) => !covered.has(id));
    if (messageIds.length === 0) {
      return { outcome: "skipped", reason: "nothing_new" };
    }

    const now = new Date();
    const interrupted = runs.find((run) => run.status === RUNNING);
    if (interrupted) {
      const attempt = interrupted.attempts + 1;
      await trx.threadRun.update(interrupted.id, {
        attempts: attempt,
        messageIds,
        updatedAt: now,
      });
      return {
        attempt,
        messageIds,
        outcome: "started",
        runId: interrupted.id,
      };
    }

    const runId = ulid().toLowerCase();
    await trx.threadRun.insert({
      attempts: 1,
      completedAt: null,
      error: null,
      id: runId,
      messageIds,
      organizationId: thread.organizationId,
      startedAt: now,
      status: RUNNING,
      threadId,
      updatedAt: now,
    });
    return { attempt: 1, messageIds, outcome: "started", runId };
  });

const requireRun = async (db: Db, runId: string) => {
  const run = await db.threadRun.one(runId).get();
  if (!run) {
    throw errors.notFound("threadRun");
  }
  return run;
};

export const runCompleteThreadRun = async (
  db: Db,
  { attempt, runId }: z.infer<typeof completeThreadRunInputSchema>
) => {
  const run = await requireRun(db, runId);
  if (run.status !== RUNNING || run.attempts !== attempt) {
    throw errors.conflict(
      "THREAD_RUN_ATTEMPT_SUPERSEDED",
      "A later attempt has taken over this run"
    );
  }
  const now = new Date();
  await db.threadRun.update(runId, {
    completedAt: now,
    status: COMPLETED,
    updatedAt: now,
  });
  return { runId };
};

/** Records the attempt's error; the run only ends once no retry is coming. */
export const runFailThreadRun = async (
  db: Db,
  { attempt, error, runId, willRetry }: z.infer<typeof failThreadRunInputSchema>
) => {
  const run = await requireRun(db, runId);
  // Either the run finished and only the reply to `complete` was lost, or a
  // later attempt has taken over. Both ways this error no longer matters.
  if (run.status !== RUNNING || run.attempts !== attempt) {
    return { runId };
  }
  const now = new Date();
  await db.threadRun.update(runId, {
    error,
    updatedAt: now,
    ...(willRetry ? {} : { completedAt: now, status: FAILED }),
  });
  return { runId };
};

/**
 * Threads whose run was cut short with no job left to retry it: the API was
 * down for every attempt, or the engine died repeatedly. The caller queues them
 * again. Runs already interrupted too often are failed here instead.
 */
export const runRecoverThreadRuns = async (db: Db) => {
  const now = new Date();
  const running = await db.threadRun.where({ status: RUNNING }).get();
  const abandoned = running.filter(
    (run) => run.updatedAt.getTime() < now.getTime() - ABANDONED_AFTER_MS
  );

  const threadIds: string[] = [];
  for (const run of abandoned) {
    if (run.attempts < MAX_ATTEMPTS) {
      threadIds.push(run.threadId);
      continue;
    }
    await db.threadRun.update(run.id, {
      completedAt: now,
      error: run.error ?? "Interrupted too many times",
      status: FAILED,
      updatedAt: now,
    });
  }
  return { threadIds };
};
