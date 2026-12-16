import type { InferLiveObject } from "@live-state/sync";
import type { ServerDB } from "@live-state/sync/server";
import { formatExternalEntityLabel } from "@workspace/schemas/external-issue";
import {
  isThreadStatus,
  PRIORITY_LABELS,
  STATUS_DUPLICATED,
  syncsUpstream,
  threadReadSchema,
  threadStatusSchema,
} from "@workspace/schemas/signals";
import { addDays } from "date-fns";
import { z } from "zod";

import { schema } from "../live-state/schema";
import { syncLinkedIssueState } from "./capability-dispatch";
import {
  fanOutEntityFinished,
  isExternalEntityFinished,
} from "./entity-finished";
import { errors } from "./errors";
import { statusActivityMetadata } from "./signals/activity";
import { runRecordActivity } from "./update-mutations";

export const setStatusInputSchema = z.object({
  activityMetadata: z.record(z.string(), z.unknown()).optional(),
  organizationId: z.string(),
  /** Internal API key only — insert timeline row without a session actor. */
  recordActivity: z.boolean().optional(),
  replicatedStr: z.string().optional(),
  source: z.string().optional(),
  status: threadStatusSchema,
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const setPriorityInputSchema = z.object({
  organizationId: z.string(),
  priority: z.number().int().min(0).max(4),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const assignUserInputSchema = z.object({
  assignedUserId: z.string().nullable(),
  organizationId: z.string(),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const linkIssueInputSchema = z.object({
  externalIssueId: z.string().min(1),
  organizationId: z.string(),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const unlinkIssueInputSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const linkPullRequestInputSchema = z.object({
  externalPrId: z.string().min(1),
  organizationId: z.string(),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const unlinkPullRequestInputSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

// Re-exported for existing importers; the taxonomy itself lives in
// @workspace/schemas/signals alongside the membership sets (ADR 0015).
export { STATUS_DUPLICATED } from "@workspace/schemas/signals";

export const markDuplicateInputSchema = z.object({
  duplicateOfThreadId: z.string().min(1),
  duplicateOfThreadName: z.string().optional(),
  organizationId: z.string(),
  source: z.string().optional(),
  threadId: z.string(),
  userId: z.string().optional(),
  userName: z.string().optional(),
});

export const THREAD_DELETION_GRACE_DAYS = 30;

export const archiveThreadInputSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
});

export const restoreThreadInputSchema = z.object({
  organizationId: z.string(),
  threadId: z.string(),
});

export const setAgentReadInputSchema = z.object({
  agentRead: threadReadSchema.nullable(),
  organizationId: z.string(),
  threadId: z.string(),
});

type ThreadWriteDb = Pick<ServerDB<typeof schema>, "thread" | "insert">;

type ThreadAssignDb = ThreadWriteDb &
  Pick<ServerDB<typeof schema>, "organizationUser">;

type ThreadIssueLinkDb = ThreadWriteDb & Pick<ServerDB<typeof schema>, "find">;

type ExternalEntityKind = "issue" | "pull_request";

const externalEntityLinkConfig = {
  issue: {
    entityType: "issue" as const,
    metadataKeys: {
      newId: "newIssueId",
      newLabel: "newIssueLabel",
      oldId: "oldIssueId",
      oldLabel: "oldIssueLabel",
    },
    threadField: "externalIssueId" as const,
    updateType: "issue_changed" as const,
  },
  pull_request: {
    entityType: "pull_request" as const,
    metadataKeys: {
      newId: "newPrId",
      newLabel: "newPrLabel",
      oldId: "oldPrId",
      oldLabel: "oldPrLabel",
    },
    threadField: "externalPrId" as const,
    updateType: "pr_changed" as const,
  },
} satisfies Record<
  ExternalEntityKind,
  {
    threadField: "externalIssueId" | "externalPrId";
    updateType: "issue_changed" | "pr_changed";
    entityType: ExternalEntityKind;
    metadataKeys: {
      oldId: string;
      newId: string;
      oldLabel: string;
      newLabel: string;
    };
  }
>;

const priorityActivityMetadata = (
  oldPriority: number,
  newPriority: number
) => ({
  newPriority,
  newPriorityLabel: PRIORITY_LABELS[newPriority] ?? null,
  oldPriority,
  oldPriorityLabel: PRIORITY_LABELS[oldPriority] ?? null,
});

const resolveAssignedUserName = async (
  db: Pick<ServerDB<typeof schema>, "organizationUser">,
  organizationId: string,
  userId: string | null
) => {
  if (!userId) {
    return null;
  }

  const orgUser = await db.organizationUser
    .first({ enabled: true, organizationId, userId })
    .include({ user: true })
    .get();

  return orgUser?.user?.name ?? null;
};

type ThreadRow = InferLiveObject<typeof schema.thread>;

export const runSetThreadStatus = async (
  db: ThreadWriteDb & Pick<ServerDB<typeof schema>, "find">,
  input: z.infer<typeof setStatusInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  },
  options?: {
    preloadedThread?: ThreadRow;
    recordActivity?: boolean;
  }
) => {
  const thread =
    options?.preloadedThread ?? (await db.thread.one(input.threadId).get());
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  // Internal callers (agent bundles) reach this without the input schema.
  if (!isThreadStatus(input.status)) {
    throw errors.badRequest(
      "INVALID_STATUS",
      `Unknown thread status: ${input.status}`
    );
  }

  const oldStatus = thread.status ?? 0;
  if (oldStatus === input.status) {
    return { thread, unchanged: true as const };
  }

  await db.thread.update(input.threadId, { status: input.status });

  // Finish a linked external issue alongside the thread. Routed by the linked
  // issue's owning integration (best-effort, never blocks the status change).
  //
  // Set membership, not `>=` (ADR 0015): `duplicated` is finished but does NOT
  // sync, because the customer's need moved to another thread rather than being
  // settled — matching `runMarkDuplicate`, which reaches that status directly
  // and syncs nothing.
  //
  // One-way. Un-finishing a thread never reopens the issue: a customer writing
  // back is not evidence the engineering work regressed, and the external system
  // is authoritative for issue state. Undo is the sole exception and reopens
  // explicitly from the `autonomousAction.undo` handler.
  const wasSyncing = syncsUpstream(oldStatus);
  const isSyncing = syncsUpstream(input.status);
  if (thread.externalIssueId && isSyncing && !wasSyncing) {
    await syncLinkedIssueState(db, {
      closed: true,
      externalIssueId: thread.externalIssueId,
      organizationId: input.organizationId,
    });
  }

  const shouldRecordActivity =
    actor.userId !== null || options?.recordActivity === true;

  if (shouldRecordActivity) {
    await runRecordActivity(db, {
      metadata: {
        ...statusActivityMetadata(oldStatus, input.status),
        ...(input.source ? { source: input.source } : {}),
        ...input.activityMetadata,
      },
      organizationId: input.organizationId,
      replicatedStr: input.replicatedStr ?? JSON.stringify({}),
      threadId: input.threadId,
      type: "status_changed",
      userId: actor.userId,
      userName: actor.userName,
    });
  }

  return {
    newStatus: input.status,
    oldStatus,
    thread: { ...thread, status: input.status },
  };
};

export const runSetThreadPriority = async (
  db: ThreadWriteDb,
  input: z.infer<typeof setPriorityInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  }
) => {
  const thread = await db.thread.one(input.threadId).get();
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  const oldPriority = thread.priority ?? 0;
  if (oldPriority === input.priority) {
    return { thread, unchanged: true as const };
  }

  await db.thread.update(input.threadId, { priority: input.priority });

  if (actor.userId !== null) {
    await runRecordActivity(db, {
      metadata: priorityActivityMetadata(oldPriority, input.priority),
      organizationId: input.organizationId,
      threadId: input.threadId,
      type: "priority_changed",
      userId: actor.userId,
      userName: actor.userName,
    });
  }

  const updated = await db.thread.one(input.threadId).get();
  return { newPriority: input.priority, oldPriority, thread: updated };
};

export const runAssignThreadUser = async (
  db: ThreadAssignDb,
  input: z.infer<typeof assignUserInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  }
) => {
  const thread = await db.thread.one(input.threadId).get();
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  const oldAssignedUserId = thread.assignedUserId ?? null;
  const newAssignedUserId = input.assignedUserId;
  if (oldAssignedUserId === newAssignedUserId) {
    return { thread, unchanged: true as const };
  }

  if (newAssignedUserId !== null) {
    const assignee = await db.organizationUser
      .first({
        enabled: true,
        organizationId: input.organizationId,
        userId: newAssignedUserId,
      })
      .get();
    if (!assignee) {
      throw errors.badRequest(
        "ASSIGNEE_NOT_IN_ORGANIZATION",
        "The assignee isn't a member of this workspace"
      );
    }
  }

  const [oldAssignedUserName, newAssignedUserName] = await Promise.all([
    resolveAssignedUserName(db, input.organizationId, oldAssignedUserId),
    resolveAssignedUserName(db, input.organizationId, newAssignedUserId),
  ]);

  await db.thread.update(input.threadId, {
    assignedUserId: newAssignedUserId,
  });

  if (actor.userId !== null) {
    await runRecordActivity(db, {
      metadata: {
        newAssignedUserId,
        newAssignedUserName,
        oldAssignedUserId,
        oldAssignedUserName,
      },
      organizationId: input.organizationId,
      threadId: input.threadId,
      type: "assigned_changed",
      userId: actor.userId,
      userName: actor.userName,
    });
  }

  const updated = await db.thread
    .one(input.threadId)
    .include({ assignedUser: true })
    .get();
  return {
    newAssignedUserId,
    oldAssignedUserId,
    thread: updated,
  };
};

export const resolveExternalEntityLabel = async (
  db: Pick<ServerDB<typeof schema>, "find">,
  organizationId: string,
  externalKey: string | null,
  type: ExternalEntityKind
) => {
  if (!externalKey) {
    return null;
  }

  const entity = Object.values(
    await db.find(schema.externalEntity, {
      where: { externalKey, organizationId, type },
    })
  )[0];

  if (!entity) {
    return null;
  }
  return formatExternalEntityLabel(entity);
};

const runLinkExternalEntity = async (
  db: ThreadIssueLinkDb,
  kind: ExternalEntityKind,
  input: {
    threadId: string;
    organizationId: string;
    externalId: string;
  },
  actor: {
    userId: string | null;
    userName: string | null;
  }
) => {
  const config = externalEntityLinkConfig[kind];
  const thread = await db.thread.one(input.threadId).get();
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  const oldId = thread[config.threadField] ?? null;
  if (oldId === input.externalId) {
    return { thread, unchanged: true as const };
  }

  const [oldLabel, newLabel] = await Promise.all([
    resolveExternalEntityLabel(
      db,
      input.organizationId,
      oldId,
      config.entityType
    ),
    resolveExternalEntityLabel(
      db,
      input.organizationId,
      input.externalId,
      config.entityType
    ),
  ]);

  await db.thread.update(input.threadId, {
    [config.threadField]: input.externalId,
  });

  if (actor.userId !== null) {
    await runRecordActivity(db, {
      metadata: {
        [config.metadataKeys.oldId]: oldId,
        [config.metadataKeys.newId]: input.externalId,
        [config.metadataKeys.oldLabel]: oldLabel,
        [config.metadataKeys.newLabel]: newLabel,
      },
      organizationId: input.organizationId,
      threadId: input.threadId,
      type: config.updateType,
      userId: actor.userId,
      userName: actor.userName,
    });

    // A human can link an entity after its upstream finish event was mirrored.
    // Give that thread the same close-loop read. Agent-originated links have a
    // null user id and deliberately do not trigger themselves.
    try {
      const linkedEntity = Object.values(
        await db.find(schema.externalEntity, {
          where: {
            deletedAt: null,
            externalKey: input.externalId,
            organizationId: input.organizationId,
            type: config.entityType,
          },
        })
      )[0];
      if (linkedEntity && isExternalEntityFinished(linkedEntity)) {
        await fanOutEntityFinished(db, linkedEntity, input.threadId);
      }
    } catch (error) {
      // The link is already committed. Keep the mutation successful and leave
      // queue recovery to the developer replay instead of hiding the saved link.
      console.error(
        `Failed to fan out finished entity ${input.externalId} after linking thread ${input.threadId}:`,
        error
      );
    }
  }

  const updated = await db.thread.one(input.threadId).get();
  return {
    thread: updated,
    [config.metadataKeys.oldId]: oldId,
    [config.metadataKeys.newId]: input.externalId,
  };
};

const runUnlinkExternalEntity = async (
  db: ThreadIssueLinkDb,
  kind: ExternalEntityKind,
  input: {
    threadId: string;
    organizationId: string;
  },
  actor: {
    userId: string | null;
    userName: string | null;
  }
) => {
  const config = externalEntityLinkConfig[kind];
  const thread = await db.thread.one(input.threadId).get();
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  const oldId = thread[config.threadField] ?? null;
  if (oldId === null) {
    return { thread, unchanged: true as const };
  }

  const oldLabel = await resolveExternalEntityLabel(
    db,
    input.organizationId,
    oldId,
    config.entityType
  );

  await db.thread.update(input.threadId, { [config.threadField]: null });

  if (actor.userId !== null) {
    await runRecordActivity(db, {
      metadata: {
        [config.metadataKeys.oldId]: oldId,
        [config.metadataKeys.newId]: null,
        [config.metadataKeys.oldLabel]: oldLabel,
        [config.metadataKeys.newLabel]: null,
      },
      organizationId: input.organizationId,
      threadId: input.threadId,
      type: config.updateType,
      userId: actor.userId,
      userName: actor.userName,
    });
  }

  const updated = await db.thread.one(input.threadId).get();
  return {
    thread: updated,
    [config.metadataKeys.oldId]: oldId,
    [config.metadataKeys.newId]: null,
  };
};

export const runLinkIssue = async (
  db: ThreadIssueLinkDb,
  input: z.infer<typeof linkIssueInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  }
) =>
  runLinkExternalEntity(
    db,
    "issue",
    {
      externalId: input.externalIssueId,
      organizationId: input.organizationId,
      threadId: input.threadId,
    },
    actor
  );

export const runUnlinkIssue = async (
  db: ThreadIssueLinkDb,
  input: z.infer<typeof unlinkIssueInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  }
) =>
  runUnlinkExternalEntity(
    db,
    "issue",
    {
      organizationId: input.organizationId,
      threadId: input.threadId,
    },
    actor
  );

export const runLinkPullRequest = async (
  db: ThreadIssueLinkDb,
  input: z.infer<typeof linkPullRequestInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  }
) =>
  runLinkExternalEntity(
    db,
    "pull_request",
    {
      externalId: input.externalPrId,
      organizationId: input.organizationId,
      threadId: input.threadId,
    },
    actor
  );

export const runUnlinkPullRequest = async (
  db: ThreadIssueLinkDb,
  input: z.infer<typeof unlinkPullRequestInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  }
) =>
  runUnlinkExternalEntity(
    db,
    "pull_request",
    {
      organizationId: input.organizationId,
      threadId: input.threadId,
    },
    actor
  );

export const runMarkDuplicate = async (
  db: ThreadWriteDb,
  input: z.infer<typeof markDuplicateInputSchema>,
  actor: {
    userId: string | null;
    userName: string | null;
  },
  options?: {
    preloadedThread?: ThreadRow;
  }
) => {
  if (input.duplicateOfThreadId === input.threadId) {
    throw errors.badRequest(
      "CANNOT_MARK_DUPLICATE_OF_SELF",
      "A thread can't be marked as a duplicate of itself"
    );
  }

  const thread =
    options?.preloadedThread ??
    (await db.thread
      .first({
        deletedAt: null,
        id: input.threadId,
        organizationId: input.organizationId,
      })
      .get());
  if (
    !thread ||
    thread.organizationId !== input.organizationId ||
    (thread.deletedAt !== null && thread.deletedAt !== undefined)
  ) {
    throw errors.notFound("thread");
  }

  const target = await db.thread
    .first({
      deletedAt: null,
      id: input.duplicateOfThreadId,
      organizationId: input.organizationId,
    })
    .get();
  if (!target) {
    throw errors.notFound("target thread");
  }

  const oldStatus = thread.status ?? 0;
  if (oldStatus === STATUS_DUPLICATED) {
    return { thread, unchanged: true as const };
  }

  await db.thread.update(input.threadId, { status: STATUS_DUPLICATED });

  const duplicateOfThreadName = input.duplicateOfThreadName ?? target.name;

  await runRecordActivity(db, {
    metadata: {
      duplicateOfThreadId: input.duplicateOfThreadId,
      duplicateOfThreadName,
      ...(input.source ? { source: input.source } : {}),
    },
    organizationId: input.organizationId,
    threadId: input.threadId,
    type: "marked_duplicate",
    userId: actor.userId,
    userName: actor.userName,
  });

  return {
    duplicateOfThreadId: input.duplicateOfThreadId,
    duplicateOfThreadName,
    oldStatus,
    thread: { ...thread, status: STATUS_DUPLICATED },
  };
};

export const runArchiveThread = async (
  db: ThreadWriteDb,
  input: z.infer<typeof archiveThreadInputSchema>,
  options?: {
    preloadedThread?: ThreadRow;
  }
) => {
  const thread =
    options?.preloadedThread ??
    (await db.thread
      .first({ id: input.threadId, organizationId: input.organizationId })
      .get());
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  if (thread.deletedAt !== null && thread.deletedAt !== undefined) {
    return { thread, unchanged: true as const };
  }

  const deletedAt = addDays(new Date(), THREAD_DELETION_GRACE_DAYS);
  await db.thread.update(input.threadId, { deletedAt });

  return {
    deletedAt,
    thread: { ...thread, deletedAt },
  };
};

export const runRestoreThread = async (
  db: ThreadWriteDb,
  input: z.infer<typeof restoreThreadInputSchema>,
  options?: {
    preloadedThread?: ThreadRow;
  }
) => {
  const thread =
    options?.preloadedThread ??
    (await db.thread
      .first({ id: input.threadId, organizationId: input.organizationId })
      .get());
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  if (thread.deletedAt === null || thread.deletedAt === undefined) {
    return { thread, unchanged: true as const };
  }

  await db.thread.update(input.threadId, { deletedAt: null });

  return {
    thread: { ...thread, deletedAt: null },
  };
};

export const runSetAgentRead = async (
  db: Pick<ServerDB<typeof schema>, "thread">,
  input: z.infer<typeof setAgentReadInputSchema>,
  options?: {
    preloadedThread?: ThreadRow;
  }
) => {
  const thread =
    options?.preloadedThread ?? (await db.thread.one(input.threadId).get());
  if (!thread || thread.organizationId !== input.organizationId) {
    throw errors.notFound("thread");
  }

  await db.thread.update(input.threadId, { agentRead: input.agentRead });

  return {
    thread: { ...thread, agentRead: input.agentRead },
  };
};
