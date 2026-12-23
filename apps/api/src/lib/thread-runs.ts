import { createServerDB } from "@live-state/sync/server";
import type { ServerDB, SQLStorage } from "@live-state/sync/server";
import type { ThreadRunStatus } from "@workspace/schemas/loops";
import { ulid } from "ulid";
import { z } from "zod";

import { schema } from "../live-state/schema";
import { storage } from "../live-state/storage";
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

type SkipReason = "nothing_new" | "thread_not_found" | "workspace_disabled";

export type StartThreadRunResult =
  | {
      attempt: number;
      messageIds: string[];
      outcome: "started";
      runId: string;
    }
  | { outcome: "skipped"; reason: SkipReason };

const RUNNING: ThreadRunStatus = "running";
const COMPLETED: ThreadRunStatus = "completed";
const FAILED: ThreadRunStatus = "failed";

/** Longer than any run or retry backoff, so an older run has lost its job. */
const ABANDONED_AFTER_MS = 10 * 60_000;
/** A run that keeps getting cut short is taken to be the cause. */
const MAX_ATTEMPTS = 15;

/**
 * Every change to a run goes through here. An attempt that lost its thread can
 * race the one that took over, and the row lock makes the loser read the
 * winner's write before it decides anything.
 */
const withLockedRuns = <T>(
  by: { runId: string } | { threadId: string },
  handler: (db: Db) => Promise<T>
): Promise<T> =>
  storage.transaction(async ({ trx }) => {
    const { internalDB } = trx as unknown as {
      internalDB: SQLStorage["internalDB"];
    };
    if ("threadId" in by) {
      // The thread's first run has no row to lock yet, so lock the thread too.
      await internalDB
        .selectFrom("thread")
        .select("id")
        .where("id", "=", by.threadId)
        .forNoKeyUpdate()
        .execute();
    }
    const runs = internalDB.selectFrom("threadRun").select("id");
    await (
      "threadId" in by
        ? runs.where("threadId", "=", by.threadId)
        : runs.where("id", "=", by.runId)
    )
      .forUpdate()
      .execute();
    return handler(createServerDB(trx, schema));
  });

/**
 * Opens a run over every message no completed run has covered yet.
 *
 * A run still marked running was cut short (a crash, or an attempt about to be
 * retried), so it is resumed rather than left behind. The caller must hold the
 * thread: two callers at once would resume the same run.
 */
export const runStartThreadRun = ({
  threadId,
}: z.infer<typeof startThreadRunInputSchema>): Promise<StartThreadRunResult> =>
  withLockedRuns({ threadId }, async (db) => {
    const now = new Date();
    const [thread, runs] = await Promise.all([
      db.thread.one(threadId).get(),
      db.threadRun.where({ threadId }).get(),
    ]);
    const interrupted = runs.find((run) => run.status === RUNNING);

    const skip = async (reason: SkipReason): Promise<StartThreadRunResult> => {
      // Nothing will resume this run any more, so it can't stay open.
      if (interrupted) {
        await db.threadRun.update(interrupted.id, {
          completedAt: now,
          error: `Interrupted, then skipped: ${reason}`,
          status: FAILED,
          updatedAt: now,
        });
      }
      return { outcome: "skipped", reason };
    };

    if (!thread || thread.deletedAt) {
      return skip("thread_not_found");
    }
    if (!areWorkerJobsEnabled(thread.organizationId)) {
      return skip("workspace_disabled");
    }

    const messages = await db.message
      .where({ threadId })
      .orderBy("createdAt", "asc")
      .get();
    const covered = new Set(
      runs
        .filter((run) => run.status === COMPLETED)
        .flatMap((run) => run.messageIds)
    );
    const messageIds = messages
      .map((message) => message.id)
      .filter((id) => !covered.has(id));
    if (messageIds.length === 0) {
      return skip("nothing_new");
    }

    if (interrupted) {
      const attempt = interrupted.attempts + 1;
      await db.threadRun.update(interrupted.id, {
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
    await db.threadRun.insert({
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

export const runCompleteThreadRun = ({
  attempt,
  runId,
}: z.infer<typeof completeThreadRunInputSchema>) =>
  withLockedRuns({ runId }, async (db) => {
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
  });

/** Records the attempt's error; the run only ends once no retry is coming. */
export const runFailThreadRun = ({
  attempt,
  error,
  runId,
  willRetry,
}: z.infer<typeof failThreadRunInputSchema>) =>
  withLockedRuns({ runId }, async (db) => {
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
  });

/**
 * Threads whose run was cut short with no job left to retry it: the API was
 * down for every attempt, or the engine died repeatedly. The caller queues them
 * again. Runs already interrupted too often are failed here instead.
 */
export const runRecoverThreadRuns = async (db: Db) => {
  const running = await db.threadRun.where({ status: RUNNING }).get();
  const abandoned = running.filter(
    (run) => run.updatedAt.getTime() < Date.now() - ABANDONED_AFTER_MS
  );

  const threadIds: string[] = [];
  for (const run of abandoned) {
    if (run.attempts < MAX_ATTEMPTS) {
      threadIds.push(run.threadId);
      continue;
    }
    await runFailThreadRun({
      attempt: run.attempts,
      error: run.error ?? "Interrupted too many times",
      runId: run.id,
      willRetry: false,
    });
  }
  return { threadIds };
};
