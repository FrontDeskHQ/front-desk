import type { ServerDB } from "@live-state/sync/server";
import {
  concernStateSchema,
  isConcernEvent,
  isLoopReply,
  isSameLoopChange,
  loopBlockerSchema,
  loopPrioritySchema,
  loopResolutionSchema,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type {
  ConcernEvent,
  LoopActionExecution,
  LoopBefore,
  LoopChange,
  LoopRecordChange,
  LoopReply,
} from "@workspace/schemas/loops";
import { isFrontDeskOriginated } from "@workspace/schemas/message-roles";
import { readActionAutonomy } from "@workspace/schemas/organization";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors } from "./errors";
import { recordHumanDecision, wakeLoop } from "./loop-events";
import { recordExecutions, recordRejection } from "./loop-history";
import type { ExecutionToRecord } from "./loop-history";
import { organizationMemberUserIds } from "./organization-membership";
import { enqueueThreadRun } from "./queue";
import { sendReply } from "./send-reply";

export const loopActionInputSchema = z.object({
  actionId: z.string(),
  /** The action's `updatedAt` when the person decided: a run can change it. */
  updatedAt: z.coerce.date(),
});

const GONE = "What it waited for is gone.";
const THREAD_DELETED = "Its thread is deleted.";
const UNSEEN_MESSAGES = "A new message came in first.";

type Db = ServerDB<typeof schema>;
type ResolutionChange = Extract<LoopChange, { kind: "set_resolution" }>;
export type LoopAction = NonNullable<
  Awaited<ReturnType<ReturnType<Db["loopAction"]["one"]>["get"]>>
>;
interface LoopRef {
  loopId: string;
  organizationId: string;
}

const concernsOf = async (trx: Db, { loopId }: LoopRef) =>
  withoutDeletedThreads(
    await trx.concern.where({ loopId }).include({ thread: true }).get()
  );

/**
 * When the witness of a resolution came about. Null without one, or when what it
 * points to is gone, was reopened, or is no longer on a thread of the loop.
 */
const witnessedAt = async (
  trx: Db,
  { witness }: ResolutionChange,
  loop: LoopRef
): Promise<Date | null> => {
  if (!witness) {
    return null;
  }
  const concerns = await concernsOf(trx, loop);
  if (witness.kind !== "entity_settled") {
    const message = await trx.message.one(witness.messageId).get();
    return message &&
      concerns.some(({ threadId }) => threadId === message.threadId)
      ? message.createdAt
      : null;
  }
  const { closedAt, externalKey } = witness;
  const entity = await trx.externalEntity
    .first({
      deletedAt: null,
      externalKey,
      organizationId: loop.organizationId,
    })
    .get();
  const isLinked = concerns.some(
    ({ thread }) =>
      thread.externalIssueId === externalKey ||
      thread.externalPrId === externalKey
  );
  if (!entity || !isLinked) {
    return null;
  }
  const finishedAt = entity.mergedAt ?? entity.closedAt;
  return entity.merged || entity.closedAt?.toISOString() === closedAt
    ? finishedAt
    : null;
};

/** What happened on the loop that no finished run has looked at. */
const unseenEvents = async (
  trx: Db,
  { loopId }: LoopRef
): Promise<ConcernEvent[]> => {
  const unfinished = await trx.loopRun
    .where({ completedAt: null, loopId })
    .get();
  const events = await Promise.all(
    [null, ...unfinished.map(({ id }) => id)].map((loopRunId) =>
      trx.loopEvent.where({ loopId, loopRunId }).get()
    )
  );
  return events
    .flat()
    .map(({ event }) => event)
    .filter(isConcernEvent);
};

const unseenEventsOf = async (
  trx: Db,
  concernId: string,
  loop: LoopRef
): Promise<ConcernEvent[]> =>
  (await unseenEvents(trx, loop)).filter(
    (event) => event.concernId === concernId
  );

const findConcern = async (trx: Db, concernId: string, loop: LoopRef) =>
  (await concernsOf(trx, loop)).find(({ id }) => id === concernId);

/**
 * Whether these threads have a message that the thread pipeline hasn't read.
 * What was sent from this loop is no news.
 */
const hasUnreadMessages = async (
  trx: Db,
  threadIds: string[],
  { loopId }: LoopRef,
  /** Only counts what was read by then. */
  readBy: Date | null = null
): Promise<boolean> => {
  const [messages, runs, actions] = await Promise.all([
    trx.message.where({ threadId: { $in: threadIds } }).get(),
    trx.threadRun.where({ threadId: { $in: threadIds } }).get(),
    trx.loopAction.where({ loopId, status: "executed" }).get(),
  ]);
  const read = new Set([
    ...runs
      .filter(({ completedAt }) => !readBy || completedAt <= readBy)
      .flatMap(({ messageIds }) => messageIds),
    ...actions.map(({ messageId }) => messageId),
  ]);
  return messages.some(
    ({ id, origin }) => !read.has(id) && !isFrontDeskOriginated(origin)
  );
};

/** Whether somebody said something that the plan to close it didn't count on. */
const hasNews = async (trx: Db, loop: LoopRef): Promise<boolean> => {
  const events = await unseenEvents(trx, loop);
  if (events.some(({ kind }) => kind !== "concern_current")) {
    return true;
  }
  const concerns = await concernsOf(trx, loop);
  return await hasUnreadMessages(
    trx,
    concerns.map(({ threadId }) => threadId),
    loop
  );
};

export type ReplyAction = LoopAction & { change: LoopReply };

/**
 * Whether the reply was written without something that was said since, by the
 * customer or a teammate. What was sent from this loop is no news. For a reply
 * that a person wrote, it is enough that the thread was read. Once it is on its
 * way, only what was read before they sent it counts.
 */
const hasUnseenMessages = async (
  trx: Db,
  { change, createdByUserId, sendAt, updatedAt }: ReplyAction,
  loop: LoopRef
): Promise<boolean> => {
  const concern = await findConcern(trx, change.concernId, loop);
  if (!concern) {
    return false;
  }
  const events = createdByUserId
    ? []
    : await unseenEventsOf(trx, concern.id, loop);
  return (
    events.length > 0 ||
    (await hasUnreadMessages(
      trx,
      [concern.threadId],
      loop,
      sendAt ? updatedAt : null
    ))
  );
};

/** When the run began that reopened the loop, unless it was resolved since. */
const reopenedAt = async (
  trx: Db,
  { loopId }: LoopRef
): Promise<Date | null> => {
  const [actions, runs] = await Promise.all([
    trx.loopAction.where({ loopId, status: "executed" }).get(),
    trx.loopRun.where({ loopId }).get(),
  ]);
  const last = actions
    .filter(({ change }) => change.kind === "set_resolution")
    .toSorted((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())
    .at(-1);
  if (
    last?.change.kind !== "set_resolution" ||
    last.change.to !== "unresolved"
  ) {
    return null;
  }
  const run = runs.find((row) =>
    row.actions?.some(({ actionId }) => actionId === last.id)
  );
  return run?.startedAt ?? last.updatedAt;
};

/** Why the loop can't get this resolution, whoever wants it. */
const resolutionFailure = async (
  trx: Db,
  change: ResolutionChange,
  loop: LoopRef
): Promise<string | null> => {
  if (change.to === "withdrawn" || change.to === "unresolved") {
    const concerns = await concernsOf(trx, loop);
    const isWithdrawn = concerns.every(({ state }) => state === "withdrawn");
    if (change.to === "withdrawn") {
      return isWithdrawn ? null : "A customer still needs it.";
    }
    return isWithdrawn ? "No customer needs it any more." : null;
  }
  if (change.to === "declined" && change.witness?.kind !== "team_stated") {
    return "Nobody on the team said no to it.";
  }
  const [at, since] = await Promise.all([
    witnessedAt(trx, change, loop),
    reopenedAt(trx, loop),
  ]);
  if (!at) {
    return "Nothing shows that it is resolved.";
  }
  return since && at <= since
    ? "What shows it is from before the loop was reopened."
    : null;
};

/**
 * The action gates: why this change is not safe to make, whoever would make it.
 * Null when it is. See Action gate in CONTEXT.md.
 */
const gateFailure = async (
  trx: Db,
  change: LoopChange,
  loop: LoopRef
): Promise<string | null> => {
  switch (change.kind) {
    case "set_resolution": {
      return await resolutionFailure(trx, change, loop);
    }
    case "set_blocker": {
      const row = await trx.loop.one(loop.loopId).get();
      return row?.resolution === "unresolved"
        ? null
        : "Nobody blocks a resolved loop.";
    }
    case "add_label": {
      const label = await trx.label.one(change.label.id).get();
      return label?.enabled && label.organizationId === loop.organizationId
        ? null
        : "The workspace no longer uses this label.";
    }
    case "mark_owed": {
      const concern = await findConcern(trx, change.concernId, loop);
      if (concern?.state !== "current") {
        return "The concern is not current any more.";
      }
      // Only the next run can say whether they are still owed anything.
      const events = await unseenEventsOf(trx, concern.id, loop);
      return events.some(({ kind }) => kind === "concern_current")
        ? "The team has just written to this customer."
        : null;
    }
    case "reply": {
      const concern = await findConcern(trx, change.concernId, loop);
      return concern?.state === "owed"
        ? null
        : "The customer is not waiting for a reply any more.";
    }
    case "set_title":
    case "set_priority":
    case "remove_label": {
      return null;
    }
    default: {
      return change satisfies never;
    }
  }
};

/** What keeps this reply from going out, whoever sends it. Null when nothing does. */
export const replyObstacle = async (
  trx: Db,
  action: ReplyAction,
  loop: LoopRef
): Promise<{ outcome: "dropped" | "waiting"; reason: string } | null> => {
  const { change, createdByUserId, sendAt } = action;
  // Restoring the thread brings its concerns back, and the draft with them.
  if (!(await findConcern(trx, change.concernId, loop))) {
    return { outcome: "waiting", reason: THREAD_DELETED };
  }
  const unseen = (await hasUnseenMessages(trx, action, loop))
    ? ({ outcome: "waiting", reason: UNSEEN_MESSAGES } as const)
    : null;
  // Somebody sent it, so it comes back to them rather than disappear.
  if (unseen && sendAt) {
    return unseen;
  }
  // They may write to anybody on the loop, also when nobody is owed anything.
  const failure = createdByUserId ? null : await gateFailure(trx, change, loop);
  return failure ? { outcome: "dropped", reason: failure } : unseen;
};

/** Why the Agent may not send a reply by itself. Null when it may. */
const replyHoldReason = async (
  trx: Db,
  reply: LoopReply,
  { loopId, organizationId }: LoopRef
): Promise<string | null> => {
  const rejected = await trx.loopAction
    .where({ loopId, status: "rejected" })
    .get();
  if (rejected.some(({ change }) => isSameLoopChange(change, reply))) {
    return "Somebody rejected this before.";
  }
  const organization = await trx.organization.one(organizationId).get();
  if (readActionAutonomy(organization?.settings).reply !== "auto") {
    return "The team decides about replies.";
  }
  if (reply.sources.length === 0) {
    return "Nothing in the docs backs it.";
  }
  const owner = (await trx.loop.one(loopId).get())?.ownerUserId;
  const members = await organizationMemberUserIds(trx, organizationId, [owner]);
  if (!owner || !members.has(owner)) {
    return "Nobody owns the loop to send it as.";
  }
  return (await trx.user.one(owner).get())?.name
    ? null
    : "The loop's owner has no name to send it as.";
};

/** Makes the change on the loop. Returns what it replaced. */
const applyChange = async (
  trx: Db,
  change: LoopRecordChange,
  { loopId }: LoopRef
): Promise<LoopBefore> => {
  const updatedAt = new Date();
  const loop = await trx.loop.one(loopId).get();
  if (!loop) {
    throw errors.notFound("loop", { id: loopId });
  }
  const blocker = loopBlockerSchema.nullable().parse(loop.blocker);
  switch (change.kind) {
    case "set_title": {
      await trx.loop.update(loopId, { title: change.to, updatedAt });
      return { title: loop.title };
    }
    case "set_priority": {
      await trx.loop.update(loopId, { priority: change.to, updatedAt });
      return {
        priority: loopPrioritySchema.nullable().parse(loop.priority),
      };
    }
    case "set_blocker": {
      await trx.loop.update(loopId, { blocker: change.to, updatedAt });
      return { blocker };
    }
    case "set_resolution": {
      // Resolved, it waits on nobody. Reopened, a run has to judge that again.
      await trx.loop.update(loopId, {
        blocker: null,
        resolution: change.to,
        updatedAt,
      });
      return {
        blocker,
        resolution: loopResolutionSchema.parse(loop.resolution),
      };
    }
    case "mark_owed": {
      const concern = await trx.concern.one(change.concernId).get();
      await trx.concern.update(change.concernId, { state: "owed", updatedAt });
      return {
        concerns: {
          [change.concernId]: concernStateSchema.parse(concern?.state),
        },
      };
    }
    case "add_label":
    case "remove_label": {
      const enabled = change.kind === "add_label";
      const id = `${loopId}:${change.label.id}`;
      const label = await trx.loopLabel.one(id).get();
      if (label) {
        await trx.loopLabel.update(id, { enabled });
      } else if (enabled) {
        await trx.loopLabel.insert({
          enabled,
          id,
          labelId: change.label.id,
          loopId,
        });
      }
      return { labels: { [change.label.id]: label?.enabled ?? false } };
    }
    default: {
      return change satisfies never;
    }
  }
};

/** Returns the id of the message. */
const sendLoopReply = async (
  trx: Db,
  { concernId, draft }: LoopReply,
  {
    acceptedByUserId,
    isAgentWritten,
    loopId,
    organizationId,
  }: LoopRef & { acceptedByUserId: string | null; isAgentWritten: boolean }
): Promise<string> => {
  const [concern, loop] = await Promise.all([
    trx.concern.one(concernId).get(),
    trx.loop.one(loopId).get(),
  ]);
  if (!concern) {
    throw errors.notFound("concern", { id: concernId });
  }
  return await sendReply(trx, {
    acceptedByUserId,
    draft,
    isAgentWritten,
    organizationId,
    ownerUserId: loop?.ownerUserId ?? null,
    threadId: concern.threadId,
  });
};

/** Whether a person wrote the reply or changed its draft. */
export const isByPerson = ({
  createdByUserId,
  editedByUserId,
}: Pick<LoopAction, "createdByUserId" | "editedByUserId">): boolean =>
  Boolean(createdByUserId ?? editedByUserId);

/**
 * Runs one waiting action through the gates, then executes it. Only a reply can
 * be held for a person: what stays inside the team never asks.
 */
export const executeAction = async (
  trx: Db,
  action: LoopAction,
  {
    acceptedByUserId = null,
    ...loop
  }: LoopRef & { acceptedByUserId?: string | null }
): Promise<LoopActionExecution> => {
  const { dependsOnActionIds, id: actionId } = action;
  let { change } = action;
  const finish = async (
    outcome: LoopActionExecution["outcome"],
    reason: string,
    before: LoopBefore = {}
  ): Promise<LoopActionExecution> => {
    if (outcome !== "waiting") {
      await trx.loopAction.update(actionId, {
        decidedByUserId: outcome === "executed" ? acceptedByUserId : null,
        sendAt: null,
        status: outcome,
        updatedAt: new Date(),
      });
    }
    return { actionId, before, change, outcome, reason };
  };

  if (dependsOnActionIds.length > 0) {
    const parents = await trx.loopAction
      .where({ id: { $in: dependsOnActionIds } })
      .get();
    // One that is gone is enough, whatever the others still wait for.
    if (
      parents.length < dependsOnActionIds.length ||
      parents.some(
        ({ status }) => status !== "waiting" && status !== "executed"
      )
    ) {
      return finish("withdrawn", GONE);
    }
    if (parents.some(({ status }) => status === "waiting")) {
      return finish("waiting", "It waits for another action.");
    }
    const messageId = parents
      .toSorted((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())
      .at(-1)?.messageId;
    if (messageId && change.kind === "set_resolution") {
      const row = await trx.loop.one(loop.loopId).get();
      if (row?.resolution !== "unresolved") {
        return finish("withdrawn", "It is resolved already.");
      }
      if (await hasNews(trx, loop)) {
        return finish("withdrawn", UNSEEN_MESSAGES);
      }
      change = { ...change, witness: { kind: "team_stated", messageId } };
      await trx.loopAction.update(actionId, { change });
    }
  }
  if (isLoopReply(change)) {
    const obstacle = await replyObstacle(trx, { ...action, change }, loop);
    if (obstacle) {
      return finish(obstacle.outcome, obstacle.reason);
    }
  } else {
    const failure = await gateFailure(trx, change, loop);
    if (failure) {
      return finish("dropped", failure);
    }
  }
  if (!acceptedByUserId && isByPerson(action)) {
    return finish("waiting", "A person is working on this draft.");
  }
  const hold =
    isLoopReply(change) && !acceptedByUserId
      ? await replyHoldReason(trx, change, loop)
      : null;
  if (hold) {
    return finish("waiting", hold);
  }
  let before: LoopBefore = {};
  if (isLoopReply(change)) {
    const messageId = await sendLoopReply(trx, change, {
      ...loop,
      acceptedByUserId,
      isAgentWritten: !action.createdByUserId,
    });
    await trx.loopAction.update(actionId, { messageId });
  } else {
    before = await applyChange(trx, change, loop);
  }
  return finish(
    "executed",
    acceptedByUserId
      ? "Somebody accepted it."
      : "The Agent may do this itself.",
    before
  );
};

/** The resolution first, because others are checked against it or wait for it. */
const executionOrder = ({ change, dependsOnActionIds }: LoopAction): number => {
  if (dependsOnActionIds.length > 0) {
    return 2;
  }
  return change.kind === "set_resolution" ? 0 : 1;
};

export const readWaitingActions = async (
  trx: Db,
  loopId: string
): Promise<LoopAction[]> =>
  await trx.loopAction.where({ loopId, status: "waiting" }).get();

const waitingOn = async (
  trx: Db,
  loopId: string,
  actionIds: readonly string[]
): Promise<LoopAction[]> =>
  (await readWaitingActions(trx, loopId)).filter(({ dependsOnActionIds }) =>
    dependsOnActionIds.some((id) => actionIds.includes(id))
  );

/** Runs what waited for these actions, now that they are decided. */
export const executeFollowing = async (
  trx: Db,
  actionIds: readonly string[],
  loop: LoopRef & { acceptedByUserId?: string | null }
): Promise<ExecutionToRecord[]> => {
  const executions: ExecutionToRecord[] = [];
  for (const action of await waitingOn(trx, loop.loopId, actionIds)) {
    executions.push({
      ...(await executeAction(trx, action, loop)),
      dependsOnActionIds: action.dependsOnActionIds,
      isNew: false,
    });
  }
  return executions;
};

/**
 * Somebody wrote something else than what this counted on, so the Agent has to
 * read it first.
 */
export const withdrawFollowing = async (
  trx: Db,
  { id, loopId }: Pick<LoopAction, "id" | "loopId">
): Promise<void> => {
  for (const action of await waitingOn(trx, loopId, [id])) {
    await trx.loopAction.update(action.id, {
      status: "withdrawn",
      updatedAt: new Date(),
    });
  }
};

/**
 * The execute block (ADR 0027): puts everything that waits on the loop through
 * the action gates, also what earlier runs left, and holds the replies that a
 * person has to send. Call it in a transaction that holds the loop.
 */
export const executeWaitingActions = async (
  trx: Db,
  loop: LoopRef,
  /** The ones this run proposed, which nobody has seen yet. */
  newActionIds: ReadonlySet<string>
): Promise<LoopActionExecution[]> => {
  // What is on its way goes out by itself.
  const waiting = (await readWaitingActions(trx, loop.loopId)).filter(
    ({ sendAt }) => !sendAt
  );
  const executions: ExecutionToRecord[] = [];
  for (const action of waiting.toSorted(
    (a, b) => executionOrder(a) - executionOrder(b) || a.id.localeCompare(b.id)
  )) {
    executions.push({
      ...(await executeAction(trx, action, loop)),
      dependsOnActionIds: action.dependsOnActionIds,
      isNew: newActionIds.has(action.id),
    });
  }
  await recordExecutions(trx, loop, executions);
  return executions;
};

/**
 * Has the thread pipeline read the replies that were sent. Call it after the
 * commit: the message hook queues a run too, but it can start before that.
 */
export const queueRepliedThreads = async (
  db: Db,
  executions: Pick<LoopActionExecution, "change" | "outcome">[]
): Promise<void> => {
  const concernIds = executions.flatMap(({ change, outcome }) =>
    outcome === "executed" && isLoopReply(change) ? [change.concernId] : []
  );
  if (concernIds.length === 0) {
    return;
  }
  const concerns = await db.concern.where({ id: { $in: concernIds } }).get();
  for (const threadId of new Set(concerns.map((row) => row.threadId))) {
    enqueueThreadRun(threadId).catch((error) => {
      console.error(`Failed to queue a run for thread ${threadId}`, error);
    });
  }
};

/**
 * Tries replies again that waited for the Agent to read this thread. When what
 * it read has nothing to do with their loop, no run of the loop would.
 */
export const retryHeldReplies = async (
  db: Db,
  threadId: string
): Promise<void> => {
  const concerns = await db.concern.where({ state: "owed", threadId }).get();
  const concernIds = new Set(concerns.map(({ id }) => id));
  const readHeld = async (trx: Db, loopId: string): Promise<LoopAction[]> =>
    (await readWaitingActions(trx, loopId)).filter(
      ({ change, sendAt }) =>
        !sendAt && isLoopReply(change) && concernIds.has(change.concernId)
    );
  const loops = new Map(
    concerns.map(({ loopId, organizationId }) => [loopId, organizationId])
  );
  for (const [loopId, organizationId] of loops) {
    if ((await readHeld(db, loopId)).length === 0) {
      continue;
    }
    const executions = await withLockedLoop(loopId, async (trx) => {
      const loop = { loopId, organizationId };
      const done: ExecutionToRecord[] = [];
      for (const action of await readHeld(trx, loopId)) {
        done.push({
          ...(await executeAction(trx, action, loop)),
          dependsOnActionIds: action.dependsOnActionIds,
          isNew: false,
        });
      }
      done.push(
        ...(await executeFollowing(
          trx,
          done.map(({ actionId }) => actionId),
          loop
        ))
      );
      await recordExecutions(trx, loop, done);
      return done;
    });
    await queueRepliedThreads(db, executions);
  }
};

export const requireLoopAction = async (
  db: Db,
  actionId: string
): Promise<LoopAction> => {
  const action = await db.loopAction.one(actionId).get();
  if (!action) {
    throw errors.notFound("loop action", { id: actionId });
  }
  return action;
};

/**
 * A person rejects a reply that waits, and what depends on it follows. Holds the
 * loop, so it never crosses a run that is finishing.
 */
export const runRejectLoopAction = async (
  db: Db,
  { id: actionId, loopId, organizationId }: LoopAction,
  { updatedAt, userId }: { updatedAt: Date; userId: string }
): Promise<void> => {
  await withLockedLoop(loopId, async (trx) => {
    const loop = { loopId, organizationId };
    // Read again: it can have changed while this waited for the loop.
    const action = await requireLoopAction(trx, actionId);
    const { change } = action;
    if (
      !isLoopReply(change) ||
      action.status !== "waiting" ||
      action.updatedAt.getTime() !== updatedAt.getTime()
    ) {
      throw errors.conflict(
        "LOOP_ACTION_CHANGED",
        "This action changed or was decided in the meantime"
      );
    }
    if (action.sendAt) {
      throw errors.conflict("REPLY_ON_ITS_WAY", "This reply is being sent");
    }
    await trx.loopAction.update(actionId, {
      decidedByUserId: userId,
      status: "rejected",
      updatedAt: new Date(),
    });
    const dependents = await executeFollowing(trx, [actionId], loop);
    await recordRejection(trx, loop, {
      action: { change, id: actionId },
      dependents,
      userId,
    });
    // Dropping one's own words says nothing to the Agent.
    if (!action.createdByUserId) {
      await recordHumanDecision(trx, loop, {
        change,
        decision: "rejected",
      });
    }
  });
  wakeLoop(loopId);
};
