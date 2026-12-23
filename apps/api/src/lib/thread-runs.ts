import type { ServerDB } from "@live-state/sync/server";
import { decodeTime, encodeTime, isValid } from "ulid";
import { z } from "zod";

import type { schema } from "../live-state/schema";
import { errors, isUniqueViolation } from "./errors";
import { areWorkerJobsEnabled } from "./feature-flag";

export const nextThreadRunInputSchema = z.object({ threadId: z.string() });
export const saveThreadRunInputSchema = z.object({
  messageIds: z.array(z.string()).min(1),
  number: z.number().int().positive(),
  startedAt: z.coerce.date(),
  threadId: z.string(),
});

type Db = ServerDB<typeof schema>;

export type NextThreadRun =
  | { messageIds: string[]; number: number; outcome: "ready" }
  | {
      outcome: "skipped";
      reason: "nothing_new" | "thread_not_found" | "workspace_disabled";
    };

/** Long enough for the queue's own retries to finish first. */
const SWEEP_AFTER_MS = 5 * 60_000;
const SWEEP_WINDOW_MS = 24 * 3_600_000;

/** The smallest message id written at `time`: ours are ULIDs, sorted by time. */
const messageIdAt = (time: number): string =>
  encodeTime(time).toLowerCase().padEnd(26, "0");

/**
 * When a message was stored. `createdAt` is when it was sent, which for an
 * import can be years ago, so it only stands in when an API caller chose an id
 * that isn't a ULID. ("7z…" is the last ULID with a readable time.)
 */
const storedAt = (message: { createdAt: Date; id: string }): number =>
  isValid(message.id) && message.id < "8"
    ? decodeTime(message.id)
    : message.createdAt.getTime();

/**
 * What the thread's next run has to cover: every message no saved run has.
 * Writes nothing; the run exists once `runSaveThreadRun` accepts it.
 */
export const runNextThreadRun = async (
  db: Db,
  { threadId }: z.infer<typeof nextThreadRunInputSchema>
): Promise<NextThreadRun> => {
  const thread = await db.thread.one(threadId).get();
  if (!thread || thread.deletedAt) {
    return { outcome: "skipped", reason: "thread_not_found" };
  }
  if (!areWorkerJobsEnabled(thread.organizationId)) {
    return { outcome: "skipped", reason: "workspace_disabled" };
  }

  // Runs first: a run saved between the two reads then only makes this number
  // stale, and saving it is refused.
  const runs = await db.threadRun.where({ threadId }).get();
  const messages = await db.message
    .where({ threadId })
    .orderBy("createdAt", "asc")
    .get();
  const covered = new Set(runs.flatMap((run) => run.messageIds));
  const messageIds = messages
    .map((message) => message.id)
    .filter((id) => !covered.has(id));
  if (messageIds.length === 0) {
    return { outcome: "skipped", reason: "nothing_new" };
  }
  return { messageIds, number: runs.length + 1, outcome: "ready" };
};

/**
 * Saves a finished run, once. The id is the thread and the run's number, so
 * when two workers did the same run the second insert is refused, and
 * everything saved in this transaction goes with it.
 */
export const runSaveThreadRun = async (
  db: Db,
  {
    messageIds,
    number,
    startedAt,
    threadId,
  }: z.infer<typeof saveThreadRunInputSchema>
): Promise<{ outcome: "already_saved" | "saved" }> => {
  const thread = await db.thread.one(threadId).get();
  if (!thread) {
    throw errors.notFound("thread");
  }
  try {
    await db.transaction(({ trx }) =>
      trx.threadRun.insert({
        completedAt: new Date(),
        id: `${threadId}:${number}`,
        messageIds,
        number,
        organizationId: thread.organizationId,
        startedAt,
        threadId,
      })
    );
    return { outcome: "saved" };
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { outcome: "already_saved" };
    }
    throw error;
  }
};

/**
 * Threads with a recent message that no run covers, because its job was never
 * queued, ran too early, or failed every attempt.
 */
export const runListUncoveredThreads = async (
  db: Db
): Promise<{ threadIds: string[] }> => {
  const now = Date.now();
  const from = now - SWEEP_WINDOW_MS;
  const until = now - SWEEP_AFTER_MS;
  // Live-State applies one range operator per condition, and types ranges on
  // dates and numbers only, though its queries support them on ids.
  interface IdFilter {
    $eq?: string;
  }
  const recent = await db.message
    .where({
      $or: [
        {
          $and: [
            { id: { $gte: messageIdAt(from) } as IdFilter },
            { id: { $lt: messageIdAt(until) } as IdFilter },
          ],
        },
        {
          $and: [
            { createdAt: { $gte: new Date(from) } },
            { createdAt: { $lt: new Date(until) } },
          ],
        },
      ],
    })
    .get();
  const messages = recent.filter((message) => {
    const time = storedAt(message);
    return time >= from && time < until;
  });
  const candidates = [...new Set(messages.map((message) => message.threadId))];
  if (candidates.length === 0) {
    return { threadIds: [] };
  }

  const [threads, runs] = await Promise.all([
    db.thread.where({ id: { $in: candidates } }).get(),
    db.threadRun.where({ threadId: { $in: candidates } }).get(),
  ]);
  const readable = new Set(
    threads
      .filter(
        (thread) =>
          !thread.deletedAt && areWorkerJobsEnabled(thread.organizationId)
      )
      .map((thread) => thread.id)
  );
  const covered = new Set(runs.flatMap((run) => run.messageIds));
  const uncovered = messages.filter(
    (message) => readable.has(message.threadId) && !covered.has(message.id)
  );
  return {
    threadIds: [...new Set(uncovered.map((message) => message.threadId))],
  };
};
