import type { ServerDB } from "@live-state/sync/server";
import {
  concernStateSchema,
  isLoopOpen,
  loopActionStatusSchema,
  loopBlockerSchema,
  loopCardSchema,
  loopPrioritySchema,
  loopResolutionSchema,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import { readActionAutonomy } from "@workspace/schemas/organization";
import { z } from "zod";

import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import { isByPerson } from "./loop-actions";
import { readThreadMessages } from "./thread-runs";

export const loopsOfConcernsInputSchema = z.object({
  concernIds: z.array(z.string()).max(200),
  organizationId: z.string(),
});

export const saveLoopCardInputSchema = z.object({
  card: loopCardSchema,
  loopId: z.string(),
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
  // First: when somebody decides about one while the rest is read, the run is
  // refused at the end instead of missing what that changed.
  const actions = await db.loopAction
    .where({ loopId, status: { $in: ["waiting", "executed", "rejected"] } })
    .get();
  const [loop, concernRows] = await Promise.all([
    db.loop.one(loopId).get(),
    // Not included in the loop: Live-State leaves dates of included rows as text.
    db.concern.where({ loopId }).include({ thread: true }).get(),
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
  const [workspaceLabels, loopLabels, organization, regressionOf] =
    await Promise.all([
      db.label.where({ enabled: true, organizationId }).get(),
      db.loopLabel.where({ enabled: true, loopId }).get(),
      db.organization.one(organizationId).get(),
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
    /** The ones that wait, were executed or a person rejected. Oldest first. */
    actions: actions
      .toSorted((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())
      .map((action) => ({
        change: action.change,
        dependsOnActionIds: action.dependsOnActionIds,
        id: action.id,
        /** Somebody wrote or edited it, so the Agent leaves it alone. */
        isByPerson: isByPerson(action),
        /** Somebody wrote it: it needs nobody to be owed anything. */
        isWrittenByPerson: action.createdByUserId !== null,
        reason: action.reason,
        sendAt: action.sendAt?.toISOString() ?? null,
        status: loopActionStatusSchema.parse(action.status),
        updatedAt: action.updatedAt.toISOString(),
      })),
    blocker: loopBlockerSchema.nullable().parse(loop.blocker),
    card: loop.card,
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
    /** The ones it has. Those the workspace no longer uses are left out. */
    labels: workspaceLabels
      .filter(({ id }) => loopLabels.some(({ labelId }) => labelId === id))
      .map(({ id, name }) => ({ id, name })),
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
    isNotNeeded: loop.notNeededAt !== null,
    organizationId,
    pendingSince: loop.pendingSince?.toISOString() ?? null,
    priority: loopPrioritySchema.nullable().parse(loop.priority),
    replyAutonomy: readActionAutonomy(organization?.settings).reply,
    regressionOf: regressionOf ? { title: regressionOf.title } : null,
    resolution: loopResolutionSchema.parse(loop.resolution),
    threads,
    title: loop.title,
    /** The ones it can get. */
    workspaceLabels: workspaceLabels.map(({ id, name }) => ({ id, name })),
  };
};
