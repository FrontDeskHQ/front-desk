import type { ServerDB } from "@live-state/sync/server";
import {
  concernStateSchema,
  loopActionStatusSchema,
  isLoopOpen,
  loopResolutionSchema,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import { z } from "zod";

import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import { readThreadMessages } from "./thread-runs";

export const loopsOfConcernsInputSchema = z.object({
  concernIds: z.array(z.string()).max(200),
  organizationId: z.string(),
});

export const readLoopInputSchema = z.object({ loopId: z.string() });

type Db = ServerDB<typeof schema>;

/**
 * The loops these concerns are in that a new concern could join, with the given
 * concerns' current gists. Account-specific concerns are left out: another
 * customer's concern must not be matched against them, even in a shared loop.
 * Unknown ids are left out: the vector index can name a concern whose run was
 * never saved.
 */
export const runLoopsOfConcerns = async (
  db: Db,
  { concernIds, organizationId }: z.infer<typeof loopsOfConcernsInputSchema>
) => {
  if (concernIds.length === 0) {
    return [];
  }
  const found = await db.concern
    .where({ id: { $in: concernIds }, organizationId })
    .include({ thread: true })
    .get();
  const matched = withoutDeletedThreads(found).filter(
    (concern) => !concern.accountSpecific
  );
  const loopIds = [...new Set(matched.map((concern) => concern.loopId))];
  if (loopIds.length === 0) {
    return [];
  }
  const loops = await db.loop
    .where({ id: { $in: loopIds }, organizationId })
    .include({ concerns: { include: { thread: true } } })
    .get();

  return loops.map((loop) => ({
    concerns: matched
      .filter((concern) => concern.loopId === loop.id)
      .map(({ gist, id }) => ({ gist, id })),
    id: loop.id,
    isOpen: isLoopOpen(loop),
    title: loop.title,
  }));
};

/**
 * A loop as it stands: its concerns, the conversations they come from, and the
 * issues and pull requests linked on those threads. Nothing of deleted threads.
 */
export const runReadLoop = async (
  db: Db,
  { loopId }: z.infer<typeof readLoopInputSchema>
) => {
  const [loop, concernRows, actions] = await Promise.all([
    db.loop.one(loopId).get(),
    // Not included in the loop: Live-State leaves dates of included rows as text.
    db.concern.where({ loopId }).include({ thread: true }).get(),
    db.loopAction
      .where({ loopId, status: { $in: ["waiting", "rejected"] } })
      .get(),
  ]);
  if (!loop) {
    throw errors.notFound("loop", { id: loopId });
  }
  const { organizationId } = loop;
  const concerns = withoutDeletedThreads(concernRows).toSorted(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime()
  );
  const threadRows = [
    ...new Map(
      concerns.map((concern) => [concern.threadId, concern.thread])
    ).values(),
  ];
  const [labels, regressionOf] = await Promise.all([
    db.label.where({ enabled: true, organizationId }).get(),
    loop.regressionOfLoopId
      ? db.loop.one(loop.regressionOfLoopId).get()
      : undefined,
  ]);

  const linkedKeys = threadRows.flatMap((thread) =>
    [thread.externalIssueId, thread.externalPrId].filter((key) => key !== null)
  );
  const [linkedRows, threads] = await Promise.all([
    linkedKeys.length > 0
      ? db.externalEntity
          .where({
            deletedAt: null,
            externalKey: { $in: [...new Set(linkedKeys)] },
            organizationId,
          })
          .get()
      : [],
    Promise.all(
      threadRows.map(async (thread) => ({
        id: thread.id,
        messages: await readThreadMessages(db, thread),
        title: thread.name,
      }))
    ),
  ]);

  return {
    /** The ones that wait, and the ones a person rejected. Oldest first. */
    actions: actions
      .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ change, dependsOnActionId, id, reason, status, updatedAt }) => ({
        change,
        dependsOnActionId,
        id,
        reason,
        status: loopActionStatusSchema.parse(status),
        updatedAt: updatedAt.toISOString(),
      })),
    concerns: concerns.map(
      ({ accountSpecific, gist, id, state, threadId }) => ({
        accountSpecific,
        gist,
        id,
        state: concernStateSchema.parse(state),
        threadId,
      })
    ),
    id: loopId,
    labels: labels.map(({ id, name }) => ({ id, name })),
    linkedWork: linkedRows.map((entity) => ({
      assignees: entity.assignees,
      body: entity.body,
      closedAt: entity.closedAt?.toISOString() ?? null,
      externalKey: entity.externalKey,
      isDraft: entity.draft ?? false,
      state: entity.merged ? "merged" : entity.state,
      threadIds: threadRows
        .filter(
          ({ externalIssueId, externalPrId }) =>
            externalIssueId === entity.externalKey ||
            externalPrId === entity.externalKey
        )
        .map((thread) => thread.id),
      title: entity.title,
      type: entity.type,
      url: entity.url,
    })),
    organizationId,
    regressionOf: regressionOf ? { title: regressionOf.title } : null,
    resolution: loopResolutionSchema.parse(loop.resolution),
    threads,
    title: loop.title,
  };
};
