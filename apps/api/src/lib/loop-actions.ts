import type { ServerDB } from "@live-state/sync/server";
import {
  autonomyKindOf,
  hasCustomerFollowedUp,
  isConclusiveWitness,
  isRejectedLoopChange,
  loopChangeTarget,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type {
  LoopActionExecution,
  LoopActionStatus,
  LoopChange,
  LoopSnapshot,
} from "@workspace/schemas/loops";
import { readActionAutonomy } from "@workspace/schemas/organization";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors } from "./errors";

export const loopActionInputSchema = z.object({
  actionId: z.string(),
  /** The action's `updatedAt` when the person decided: a run can change it. */
  updatedAt: z.coerce.date(),
});

type Db = ServerDB<typeof schema>;
type ResolutionChange = Extract<LoopChange, { kind: "set_resolution" }>;
type LoopAction = NonNullable<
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

/**
 * Whether the team told this customer something that no finished run has looked
 * at. Only the next run can say whether they are still owed anything.
 */
const wasJustTold = async (
  trx: Db,
  concernId: string,
  { loopId }: LoopRef
): Promise<boolean> => {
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
    .some(
      ({ event }) =>
        event.kind === "concern_current" && event.concernId === concernId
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
      if (change.value === "delivered") {
        return (await witnessedAt(trx, change, loop))
          ? null
          : "Nothing shows that it was delivered.";
      }
      if (change.value === "withdrawn") {
        const concerns = await concernsOf(trx, loop);
        return concerns.every(({ state }) => state === "withdrawn")
          ? null
          : "A customer still needs it.";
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
      const concern = (await concernsOf(trx, loop)).find(
        ({ id }) => id === change.concernId
      );
      if (concern?.state !== "current") {
        return "The concern is not current any more.";
      }
      return (await wasJustTold(trx, concern.id, loop))
        ? "The team has just written to this customer."
        : null;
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

/** Why the Agent may not make this change by itself. Null when it may. */
const holdReason = async (
  trx: Db,
  change: LoopChange,
  { isForCustomer, ...loop }: LoopRef & { isForCustomer: boolean }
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
  const kind = autonomyKindOf(change, { isForCustomer });
  if (!kind) {
    return null;
  }
  const organization = await trx.organization.one(loop.organizationId).get();
  if (readActionAutonomy(organization?.settings)[kind] !== "auto") {
    return "The team decides about this kind of action.";
  }
  const last = actions.findLast(
    (action) =>
      action.status === "executed" &&
      loopChangeTarget(action.change) === loopChangeTarget(change)
  );
  const isReopened =
    last?.change.kind === "set_resolution" &&
    last.change.value === "unresolved";
  // Resolving a loop that somebody agreed to reopen is what they wait for.
  if (last?.decidedByUserId && !isReopened) {
    return "It goes against what somebody accepted.";
  }
  if (change.kind !== "set_resolution") {
    return null;
  }
  switch (change.value) {
    case "unresolved": {
      return null;
    }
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

/** Makes the change on the loop. */
const applyChange = async (
  trx: Db,
  change: LoopChange,
  { loopId }: LoopRef
): Promise<void> => {
  const updatedAt = new Date();
  switch (change.kind) {
    case "set_title": {
      await trx.loop.update(loopId, { title: change.value, updatedAt });
      break;
    }
    case "set_priority": {
      await trx.loop.update(loopId, { priority: change.value, updatedAt });
      break;
    }
    case "set_blocker": {
      await trx.loop.update(loopId, { blocker: change.value, updatedAt });
      break;
    }
    case "set_resolution": {
      // Resolved, it waits on nobody. Reopened, a run has to judge that again.
      await trx.loop.update(loopId, {
        blocker: null,
        resolution: change.value,
        updatedAt,
      });
      break;
    }
    case "mark_owed": {
      await trx.concern.update(change.concernId, { state: "owed", updatedAt });
      break;
    }
    case "add_label":
    case "remove_label": {
      const enabled = change.kind === "add_label";
      const id = `${loopId}:${change.label.id}`;
      if (await trx.loopLabel.one(id).get()) {
        await trx.loopLabel.update(id, { enabled });
      } else if (enabled) {
        await trx.loopLabel.insert({
          enabled,
          id,
          labelId: change.label.id,
          loopId,
        });
      }
      break;
    }
    default: {
      change satisfies never;
    }
  }
};

/** Runs one waiting action through the gates, then executes it unless held. */
const executeAction = async (
  trx: Db,
  action: LoopAction,
  {
    acceptedByUserId = null,
    isForCustomer = false,
    ...loop
  }: LoopRef & {
    acceptedByUserId?: string | null;
    isForCustomer?: boolean;
  }
): Promise<LoopActionExecution> => {
  const { change, dependsOnActionId, id: actionId } = action;
  const finish = async (
    outcome: LoopActionExecution["outcome"],
    reason: string
  ): Promise<LoopActionExecution> => {
    if (outcome !== "waiting") {
      await trx.loopAction.update(actionId, {
        decidedByUserId: outcome === "executed" ? acceptedByUserId : null,
        status: outcome,
        updatedAt: new Date(),
      });
    }
    return { actionId, change, outcome, reason };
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
  const failure = await gateFailure(trx, change, loop);
  if (failure) {
    return finish("dropped", failure);
  }
  const hold = acceptedByUserId
    ? null
    : await holdReason(trx, change, { ...loop, isForCustomer });
  if (hold) {
    return finish("waiting", hold);
  }
  await applyChange(trx, change, loop);
  return finish(
    "executed",
    acceptedByUserId ? "Somebody accepted it." : "The Agent may do this itself."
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
  {
    id: loopRunId,
    loopId,
    organizationId,
    snapshot,
  }: LoopRef & { id: string; snapshot: LoopSnapshot }
): Promise<LoopActionExecution[]> => {
  const loop = { loopId, organizationId };
  const [concerns, events, waiting] = await Promise.all([
    concernsOf(trx, loop),
    trx.loopEvent.where({ loopRunId }).get(),
    readWaitingActions(trx, loopId),
  ]);
  const isForCustomer =
    snapshot.resolution.value === "unresolved" &&
    hasCustomerFollowedUp(
      events.map(({ event }) => event),
      concerns
    );
  const executions: LoopActionExecution[] = [];
  for (const action of waiting.toSorted(
    (a, b) => executionOrder(a) - executionOrder(b) || a.id.localeCompare(b.id)
  )) {
    executions.push(
      await executeAction(trx, action, { ...loop, isForCustomer })
    );
  }
  return executions;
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
export const runDecideLoopAction = (
  { id: actionId, loopId, organizationId }: LoopAction,
  {
    decision,
    updatedAt,
    userId,
  }: { decision: "accept" | "reject"; updatedAt: Date; userId: string }
): Promise<{ reason: string; status: LoopActionStatus }> =>
  withLockedLoop(loopId, async (trx) => {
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
    let decided: { reason: string; status: LoopActionStatus };
    if (decision === "accept") {
      const { outcome, reason } = await executeAction(trx, action, {
        ...loop,
        acceptedByUserId: userId,
      });
      if (outcome === "waiting") {
        throw errors.conflict(
          "LOOP_ACTION_DEPENDS_ON_ANOTHER",
          "Another action has to be accepted first"
        );
      }
      decided = { reason, status: outcome };
    } else {
      await trx.loopAction.update(actionId, {
        decidedByUserId: userId,
        status: "rejected",
        updatedAt: new Date(),
      });
      decided = { reason: "Somebody rejected it.", status: "rejected" };
    }
    for (const dependent of await readWaitingActions(trx, loopId)) {
      if (dependent.dependsOnActionId === actionId) {
        await executeAction(trx, dependent, loop);
      }
    }
    return decided;
  });
