import type { ServerDB } from "@live-state/sync/server";
import type { ThreadRunStatus } from "@workspace/schemas/loops";
import { ulid } from "ulid";
import { z } from "zod";

import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import { areWorkerJobsEnabled } from "./feature-flag";

export const startThreadRunInputSchema = z.object({ threadId: z.string() });
export const completeThreadRunInputSchema = z.object({ runId: z.string() });
export const failThreadRunInputSchema = z.object({
  error: z.string(),
  runId: z.string(),
  willRetry: z.boolean(),
});

type Db = ServerDB<typeof schema>;

export type StartThreadRunResult =
  | { messageIds: string[]; outcome: "started"; runId: string }
  | {
      outcome: "skipped";
      reason: "nothing_new" | "thread_not_found" | "workspace_disabled";
    };

const RUNNING: ThreadRunStatus = "running";
const COMPLETED: ThreadRunStatus = "completed";
const FAILED: ThreadRunStatus = "failed";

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

    const interrupted = runs.find((run) => run.status === RUNNING);
    if (interrupted) {
      await trx.threadRun.update(interrupted.id, {
        attempts: interrupted.attempts + 1,
        messageIds,
      });
      return { messageIds, outcome: "started", runId: interrupted.id };
    }

    const runId = ulid().toLowerCase();
    await trx.threadRun.insert({
      attempts: 1,
      completedAt: null,
      error: null,
      id: runId,
      messageIds,
      organizationId: thread.organizationId,
      startedAt: new Date(),
      status: RUNNING,
      threadId,
    });
    return { messageIds, outcome: "started", runId };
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
  { runId }: z.infer<typeof completeThreadRunInputSchema>
) => {
  await requireRun(db, runId);
  await db.threadRun.update(runId, {
    completedAt: new Date(),
    status: COMPLETED,
  });
  return { runId };
};

/** Records the attempt's error; the run only ends once no retry is coming. */
export const runFailThreadRun = async (
  db: Db,
  { error, runId, willRetry }: z.infer<typeof failThreadRunInputSchema>
) => {
  const run = await requireRun(db, runId);
  // The run finished and only the reply to `complete` was lost.
  if (run.status === COMPLETED) {
    return { runId };
  }
  await db.threadRun.update(runId, {
    error,
    ...(willRetry ? {} : { completedAt: new Date(), status: FAILED }),
  });
  return { runId };
};
