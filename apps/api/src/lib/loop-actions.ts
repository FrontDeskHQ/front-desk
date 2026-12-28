import type { ServerDB } from "@live-state/sync/server";
import {
  autonomyKindOf,
  concernStateSchema,
  isConcernEvent,
  isConclusiveWitness,
  isLoopReply,
  isRejectedLoopChange,
  loopBlockerSchema,
  loopChangeTarget,
  loopPrioritySchema,
  loopResolutionSchema,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type {
  ConcernEvent,
  LoopActionExecution,
  LoopActionStatus,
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

const THREAD_DELETED = "Its thread is deleted.";
const UNSEEN_MESSAGES = "The Agent hasn't read the latest messages yet.";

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

/** What happened to a concern that no finished run has looked at. */
const unseenEvents = async (
  trx: Db,
  concernId: string,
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
    .filter(isConcernEvent)
    .filter((event) => event.concernId === concernId);
};

const findConcern = async (trx: Db, concernId: string, loop: LoopRef) =>
  (await concernsOf(trx, loop)).find(({ id }) => id === concernId);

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
  const { threadId } = concern;
  const [events, messages, runs, actions] = await Promise.all([
    createdByUserId ? [] : unseenEvents(trx, concern.id, loop),
    trx.message.where({ threadId }).get(),
    trx.threadRun.where({ threadId }).get(),
    trx.loopAction.where({ loopId: loop.loopId, status: "executed" }).get(),
  ]);
  const read = new Set([
    ...runs
      .filter(({ completedAt }) => !sendAt || completedAt <= updatedAt)
      .flatMap(({ messageIds }) => messageIds),
    ...actions.map(({ messageId }) => messageId),
  ]);
  return (
    events.length > 0 ||
    messages.some(
      ({ id, origin }) => !read.has(id) && !isFrontDeskOriginated(origin)
    )
  );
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
      if (change.to === "delivered") {
        return (await witnessedAt(trx, change, loop))
          ? null
          : "Nothing shows that it was delivered.";
      }
      if (change.to === "withdrawn" || change.to === "unresolved") {
        const concerns = await concernsOf(trx, loop);
        const isWithdrawn = concerns.every(
          ({ state }) => state === "withdrawn"
        );
        if (change.to === "withdrawn") {
          return isWithdrawn ? null : "A customer still needs it.";
        }
        return isWithdrawn ? "No customer needs it any more." : null;
      }
      return null;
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
      const events = await unseenEvents(trx, concern.id, loop);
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

/** Why the Agent can't send a reply by itself. Null when it can. */
const replyHoldReason = async (
  trx: Db,
  { sources }: LoopReply,
  { loopId, organizationId }: LoopRef
): Promise<string | null> => {
  if (sources.length === 0) {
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

/** Why the Agent may not make this change by itself. Null when it may. */
const holdReason = async (
  trx: Db,
  change: LoopChange,
  loop: LoopRef
): Promise<string | null> => {
  const actions = (
    await trx.loopAction.where({ loopId: loop.loopId }).get()
  ).toSorted((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
  if (
    actions.some(
      (action) =>
        action.status === "rejected" &&
        isRejectedLoopChange(action.change, change)
    )
  ) {
    return "Somebody rejected this before.";
  }
  const kind = autonomyKindOf(change);
  if (!kind) {
    return null;
  }
  const organization = await trx.organization.one(loop.organizationId).get();
  if (readActionAutonomy(organization?.settings)[kind] !== "auto") {
    return "The team decides about this kind of action.";
  }
  if (isLoopReply(change)) {
    return await replyHoldReason(trx, change, loop);
  }
  const last = actions.findLast(
    (action) =>
      action.status === "executed" &&
      loopChangeTarget(action.change) === loopChangeTarget(change)
  );
  const isReopened =
    last?.change.kind === "set_resolution" && last.change.to === "unresolved";
  // Resolving a loop that somebody agreed to reopen is what they wait for.
  if (last?.decidedByUserId && !isReopened) {
    return "It goes against what somebody accepted.";
  }
  if (change.kind !== "set_resolution") {
    return null;
  }
  switch (change.to) {
    case "answered":
    case "delivered": {
      const at = await witnessedAt(trx, change, loop);
      if (!at || !isConclusiveWitness(change.witness)) {
        return "Neither a customer nor finished linked work confirms it.";
      }
      return isReopened && at <= last.updatedAt
        ? "What confirms it is from before the loop was reopened."
        : null;
    }
    default: {
      return "Only a person closes a loop this way.";
    }
  }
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

/** Runs one waiting action through the gates, then executes it unless held. */
export const executeAction = async (
  trx: Db,
  action: LoopAction,
  {
    acceptedByUserId = null,
    ...loop
  }: LoopRef & { acceptedByUserId?: string | null }
): Promise<LoopActionExecution> => {
  const { change, dependsOnActionId, id: actionId } = action;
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

  if (dependsOnActionId) {
    const parent = await trx.loopAction.one(dependsOnActionId).get();
    if (parent?.status === "waiting") {
      return finish("waiting", "It waits for another action.");
    }
    if (parent?.status !== "executed") {
      return finish("withdrawn", "The action it waited for is gone.");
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
  const hold = acceptedByUserId ? null : await holdReason(trx, change, loop);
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
const executionOrder = ({ change, dependsOnActionId }: LoopAction): number => {
  if (dependsOnActionId) {
    return 2;
  }
  return change.kind === "set_resolution" ? 0 : 1;
};

export const readWaitingActions = async (
  trx: Db,
  loopId: string
): Promise<LoopAction[]> =>
  await trx.loopAction.where({ loopId, status: "waiting" }).get();

/**
 * The execute block (ADR 0027): puts everything that waits on the loop through
 * the action gates and the autonomy settings, also what earlier runs left. Call
 * it in a transaction that holds the loop.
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
      dependsOnActionId: action.dependsOnActionId,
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
          dependsOnActionId: action.dependsOnActionId,
          isNew: false,
        });
      }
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
 * A person accepts or rejects a waiting action, and what depends on it follows.
 * An accepted action still goes through the gates, so it can be dropped. Holds
 * the loop, so it never crosses a run that is finishing.
 */
export const runDecideLoopAction = async (
  db: Db,
  { id: actionId, loopId, organizationId }: LoopAction,
  {
    decision,
    updatedAt,
    userId,
  }: { decision: "accept" | "reject"; updatedAt: Date; userId: string }
): Promise<{ reason: string; status: LoopActionStatus }> => {
  const executions: ExecutionToRecord[] = [];
  const decided = await withLockedLoop(loopId, async (trx) => {
    const loop = { loopId, organizationId };
    // Read again: it can have changed while this waited for the loop.
    const action = await requireLoopAction(trx, actionId);
    if (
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
    if (decision === "accept" && isLoopReply(action.change)) {
      throw errors.badRequest(
        "LOOP_ACTION_IS_A_REPLY",
        "Send a reply instead of accepting it"
      );
    }
    let result: { reason: string; status: LoopActionStatus };
    if (decision === "accept") {
      const execution = await executeAction(trx, action, {
        ...loop,
        acceptedByUserId: userId,
      });
      executions.push({ ...execution, dependsOnActionId: null, isNew: false });
      const { outcome, reason } = execution;
      if (outcome === "waiting") {
        throw errors.conflict(
          "LOOP_ACTION_DEPENDS_ON_ANOTHER",
          "Another action has to be accepted first"
        );
      }
      result = { reason, status: outcome };
    } else {
      await trx.loopAction.update(actionId, {
        decidedByUserId: userId,
        status: "rejected",
        updatedAt: new Date(),
      });
      result = { reason: "Somebody rejected it.", status: "rejected" };
    }
    for (const dependent of await readWaitingActions(trx, loopId)) {
      if (dependent.dependsOnActionId === actionId) {
        executions.push({
          ...(await executeAction(trx, dependent, loop)),
          dependsOnActionId: actionId,
          isNew: false,
        });
      }
    }
    await (decision === "accept"
      ? recordExecutions(trx, loop, executions, userId)
      : recordRejection(trx, loop, { action, dependents: executions, userId }));
    // Dropping one's own words says nothing to the Agent.
    if (result.status !== "dropped" && !action.createdByUserId) {
      await recordHumanDecision(trx, loop, {
        change: action.change,
        decision: decision === "accept" ? "approved" : "rejected",
      });
    }
    return result;
  });
  wakeLoop(loopId);
  await queueRepliedThreads(db, executions);
  return decided;
};
