import type { ServerDB } from "@live-state/sync/server";
import {
  concernChangeSchema,
  concernPlacementSchema,
  concernStateSchema,
  isLoopOpen,
  isLoopReply,
  isLoopShareable,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type { ConcernChange, ConcernEvent } from "@workspace/schemas/loops";
import { decodeTime, encodeTime, isValid } from "ulid";
import { z } from "zod";

import { withLockedRows } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors, isUniqueViolation } from "./errors";
import { areWorkerJobsEnabled } from "./feature-flag";
import { retryHeldReplies } from "./loop-actions";
import { recordLoopEvent, wakeLoop } from "./loop-events";
import { recordConcernUpdates } from "./loop-history";
import {
  defaultLoopOwnerId,
  organizationMemberUserIds,
} from "./organization-membership";

export const nextThreadRunInputSchema = z.object({ threadId: z.string() });
export const saveThreadRunInputSchema = z.object({
  concernChanges: z.array(concernChangeSchema),
  messageIds: z.array(z.string()).min(1),
  number: z.number().int().positive(),
  placements: z.array(concernPlacementSchema),
  startedAt: z.coerce.date(),
  threadId: z.string(),
});

type Db = ServerDB<typeof schema>;

type SkipReason = "nothing_new" | "thread_not_found" | "workspace_disabled";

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

const skipped = (reason: SkipReason) =>
  ({ outcome: "skipped", reason }) as const;

/** Imported messages can share a time, so the id settles their order. */
const byAge = (
  a: { createdAt: Date; id: string },
  b: { createdAt: Date; id: string }
): number =>
  a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);

/** The thread's messages, oldest first, with which side wrote each. */
export const readThreadMessages = async (
  db: Db,
  { id: threadId, organizationId }: { id: string; organizationId: string }
) => {
  const rows = await db.message
    .where({ threadId })
    .include({ author: true })
    .get();
  const memberIds = await organizationMemberUserIds(
    db,
    organizationId,
    rows.map((message) => message.author.userId)
  );
  return rows.toSorted(byAge).map(({ author, content, createdAt, id }) => ({
    authorId: author.id,
    authorName: author.name,
    content,
    // Only workspace members are known teammates (ADR 0017).
    from:
      author.userId && memberIds.has(author.userId)
        ? ("team" as const)
        : ("customer" as const),
    id,
    sentAt: createdAt.toISOString(),
  }));
};

/** What sent replies left unanswered, oldest first, for each concern. */
const readPartialReplies = async (
  db: Db,
  concerns: { id: string; loopId: string }[]
): Promise<Map<string, { messageId: string; missing: string }[]>> => {
  const loopIds = [...new Set(concerns.map(({ loopId }) => loopId))];
  const rows =
    loopIds.length > 0
      ? await db.loopAction
          .where({ loopId: { $in: loopIds }, status: "executed" })
          .get()
      : [];
  const actions = rows.toSorted(
    (a, b) => a.updatedAt.getTime() - b.updatedAt.getTime()
  );
  return new Map(
    concerns.map(({ id }) => [
      id,
      actions.flatMap(({ change, messageId }) =>
        isLoopReply(change) &&
        change.concernId === id &&
        change.missing &&
        messageId
          ? [{ messageId, missing: change.missing }]
          : []
      ),
    ])
  );
};

/**
 * What the thread's next run has to cover, every message no saved run has, and
 * the thread as it stands. Writes nothing; the run exists once
 * `runSaveThreadRun` accepts it.
 */
export const runNextThreadRun = async (
  db: Db,
  { threadId }: z.infer<typeof nextThreadRunInputSchema>
) => {
  const thread = await db.thread.one(threadId).get();
  if (!thread || thread.deletedAt) {
    return skipped("thread_not_found");
  }
  if (!areWorkerJobsEnabled(thread.organizationId)) {
    return skipped("workspace_disabled");
  }

  // Runs first: a run saved between the two reads then only makes this number
  // stale, and saving it is refused.
  const runs = await db.threadRun.where({ threadId }).get();
  const [concerns, messages] = await Promise.all([
    db.concern.where({ threadId }).get(),
    readThreadMessages(db, thread),
  ]);
  const covered = new Set(runs.flatMap((run) => run.messageIds));
  const messageIds = messages
    .map((message) => message.id)
    .filter((id) => !covered.has(id));
  if (messageIds.length === 0) {
    return skipped("nothing_new");
  }

  const partialReplies = await readPartialReplies(db, concerns);
  return {
    concerns: concerns
      .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ accountSpecific, gist, id, loopId, state }) => ({
        accountSpecific,
        gist,
        id,
        loopId,
        /** Replies of the Agent that left part of it unanswered. */
        partialReplies: partialReplies.get(id) ?? [],
        state: concernStateSchema.parse(state),
      })),
    messageIds,
    messages,
    number: runs.length + 1,
    organizationId: thread.organizationId,
    outcome: "ready",
    threadId,
    threadTitle: thread.name,
  } as const;
};

/**
 * A loop can close or open again while the run is deciding. The save is then
 * refused, and the retry decides with the loop as it is now.
 */
const requireLoop = async (
  db: Db,
  {
    id,
    isOpen,
    organizationId,
  }: { id: string; isOpen: boolean; organizationId: string }
): Promise<{ concerns: { accountSpecific: boolean; id: string }[] }> => {
  const loop = await db.loop
    .one(id)
    .include({ concerns: { include: { thread: true } } })
    .get();
  if (loop?.organizationId !== organizationId) {
    throw errors.notFound("loop", { id });
  }
  if (isLoopOpen(loop) !== isOpen) {
    throw errors.conflict(
      "LOOP_CHANGED",
      `This loop ${isOpen ? "closed" : "opened again"} during the run`
    );
  }
  return { concerns: withoutDeletedThreads(loop.concerns) };
};

/** What a change to a known concern means for its loop. */
const loopEventsOfChange = (
  {
    concernId,
    followUpMessageIds,
    replyMessageIds,
    state,
    stateBefore,
  }: ConcernChange,
  newMessageIds: string[]
): ConcernEvent[] => {
  const events: ConcernEvent[] = [];
  const isNewState = state !== stateBefore;
  // Only the customer can make a concern owed again or withdraw it.
  if (followUpMessageIds.length > 0 || (isNewState && state !== "current")) {
    events.push({
      concernId,
      kind: "follow_up",
      messageIds: followUpMessageIds,
    });
  }
  // The customer can know where things stand already, and the reply still says
  // something new about the loop, such as that the fix is live.
  if (state === "current" && (isNewState || replyMessageIds.length > 0)) {
    events.push({
      concernId,
      kind: "concern_current",
      // Other new messages can be about another loop.
      messageIds: replyMessageIds.length > 0 ? replyMessageIds : newMessageIds,
    });
  }
  return events;
};

/** Something happened on a loop that a person had put out of the way. */
const bringLoopBack = async (
  trx: Db,
  loopId: string,
  { isFromCustomer }: { isFromCustomer: boolean }
): Promise<void> => {
  await trx.loop.update(loopId, {
    notNeededAt: null,
    ...(isFromCustomer && { snoozedUntil: null }),
  });
};

/**
 * Saves a finished run, once, with everything it found. The id is the thread
 * and the run's number, so when two workers did the same run the second insert
 * is refused, and everything else in the transaction goes with it.
 */
export const runSaveThreadRun = async (
  db: Db,
  run: z.infer<typeof saveThreadRunInputSchema>
): Promise<{ outcome: "already_saved" | "saved" }> => {
  const { concernChanges, messageIds, number, placements, threadId } = run;
  const thread = await db.thread.one(threadId).get();
  if (!thread) {
    throw errors.notFound("thread");
  }
  const { organizationId } = thread;
  const now = new Date();
  const wokenLoopIds = new Set<string>();
  const knownConcerns = await db.concern.where({ threadId }).get();
  // Held, so an action cannot close a loop while a concern joins it.
  const touchedLoopIds = [
    ...new Set([
      ...knownConcerns.map(({ loopId }) => loopId),
      ...placements.flatMap(({ loop }) =>
        loop.kind === "joined" ? loop.id : []
      ),
    ]),
  ].toSorted();

  try {
    await withLockedRows(
      [
        // Loops before concerns, as `withLockedLoop` does, so neither deadlocks.
        ...touchedLoopIds.map((value) => ({
          column: "id",
          table: "loop" as const,
          value,
        })),
        { column: "threadId", table: "concern", value: threadId },
      ],
      async (trx) => {
        // First, so a run that lost the race stops here.
        await trx.threadRun.insert({
          completedAt: now,
          concernChanges,
          id: `${threadId}:${number}`,
          messageIds,
          number,
          organizationId,
          placements,
          startedAt: run.startedAt,
          threadId,
        });
        const read = await trx.message
          .where({
            id: {
              $in: [...messageIds, thread.agentReadMessageId].filter(
                (id) => id !== null
              ),
            },
          })
          .get();
        // An older one can be read last, when a thread is imported.
        await trx.thread.update(threadId, {
          agentReadMessageId: read.toSorted(byAge).at(-1)?.id,
        });

        // Before the changes, so loops are checked as the run saw them. A change
        // can close the loop a new concern joins, when the customer withdraws and
        // asks again in one run, and every retry would be refused the same way.
        // Whether a concern is account-specific does count as this run judged it.
        const judged = new Map(
          concernChanges.map((change) => [change.concernId, change])
        );
        for (const placement of placements) {
          const { accountSpecific, concernId, gist, loop, state, updates } =
            placement;
          if (loop.kind === "opened") {
            if (loop.regressionOfLoopId) {
              await requireLoop(trx, {
                id: loop.regressionOfLoopId,
                isOpen: false,
                organizationId,
              });
            }
            await trx.loop.insert({
              blocker: null,
              card: null,
              createdAt: now,
              id: loop.id,
              notNeededAt: null,
              organizationId,
              ownerUserId: await defaultLoopOwnerId(trx, organizationId),
              pendingSince: null,
              priority: null,
              regressionOfLoopId: loop.regressionOfLoopId,
              resolution: "unresolved",
              snoozedUntil: null,
              title: loop.title,
              updatedAt: now,
            });
          } else {
            const { concerns } = await requireLoop(trx, {
              id: loop.id,
              isOpen: true,
              organizationId,
            });
            const isShareable = isLoopShareable(
              concerns.map((concern) => judged.get(concern.id) ?? concern)
            );
            if (accountSpecific || !isShareable) {
              throw errors.conflict(
                "LOOP_NOT_SHAREABLE",
                "One customer's own request never shares a loop"
              );
            }
          }
          await trx.concern.insert({
            accountSpecific,
            createdAt: now,
            gist,
            id: concernId,
            loopId: loop.id,
            organizationId,
            state,
            threadId,
            updatedAt: now,
          });
          await bringLoopBack(trx, loop.id, { isFromCustomer: true });
          await recordLoopEvent(trx, {
            event: { concernId, kind: "concern_attached", messageIds },
            loopId: loop.id,
            organizationId,
          });
          await recordConcernUpdates(
            trx,
            { loopId: loop.id, organizationId },
            { concernId, updates }
          );
          wokenLoopIds.add(loop.id);
        }

        const sentFromLoops = new Set(
          (
            await trx.loopAction.where({ messageId: { $in: messageIds } }).get()
          ).map(({ messageId }) => messageId)
        );
        for (const change of concernChanges) {
          const { accountSpecific, concernId, gist, state, stateBefore } =
            change;
          const concern = await trx.concern.one(concernId).get();
          if (concern?.threadId !== threadId) {
            throw errors.notFound("concern", { id: concernId });
          }
          // A loop run can mark it as owed meanwhile, and that must not be undone.
          if (concern.state !== stateBefore) {
            throw errors.conflict(
              "CONCERN_CHANGED",
              "The state of a concern changed during the run"
            );
          }
          await trx.concern.update(concernId, {
            accountSpecific,
            gist,
            state,
            updatedAt: now,
          });
          const about = [
            ...change.followUpMessageIds,
            ...change.replyMessageIds,
          ];
          // Reading what was sent from a loop is no news about it.
          if (
            (about.length > 0 ? about : messageIds).some(
              (id) => !sentFromLoops.has(id)
            )
          ) {
            await bringLoopBack(trx, concern.loopId, {
              isFromCustomer: change.followUpMessageIds.length > 0,
            });
          }
          await recordConcernUpdates(
            trx,
            { loopId: concern.loopId, organizationId },
            change
          );
          for (const event of loopEventsOfChange(change, messageIds)) {
            await recordLoopEvent(trx, {
              event,
              loopId: concern.loopId,
              organizationId,
            });
            wokenLoopIds.add(concern.loopId);
          }
        }
      }
    );
    // Only after the commit: an earlier job could run before the events exist.
    for (const loopId of wokenLoopIds) {
      wakeLoop(loopId);
    }
    // The run is saved, so this must not make it look failed.
    retryHeldReplies(db, threadId).catch((error) => {
      console.error(`Failed to retry replies on thread ${threadId}`, error);
    });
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
