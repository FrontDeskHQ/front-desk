import type { ServerDB } from "@live-state/sync/server";
import {
  autonomyKindOf,
  isConclusiveWitness,
  isRejectedLoopChange,
  loopChangeTarget,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type {
  LoopActionExecution,
  LoopActionStatus,
  LoopChange,
  LoopWitness,
} from "@workspace/schemas/loops";
import { readActionAutonomy } from "@workspace/schemas/organization";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors } from "./errors";

export const loopActionInputSchema = z.object({ actionId: z.string() });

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

/** Whether what the witness points to is still there and still says it. */
const isWitnessStanding = async (
  trx: Db,
  witness: LoopWitness,
  loop: LoopRef
): Promise<boolean> => {
  const concerns = await concernsOf(trx, loop);
  if (witness.kind !== "entity_settled") {
    const message = await trx.message.one(witness.messageId).get();
    return concerns.some(({ threadId }) => threadId === message?.threadId);
  }
  const { closedAt, externalKey } = witness;
  const entity = await trx.externalEntity
    .first({
      deletedAt: null,
      externalKey,
      organizationId: loop.organizationId,
    })
    .get();
  if (!entity) {
    return false;
  }
  const isFinished =
    entity.merged ||
    (entity.closedAt !== null && entity.closedAt.toISOString() === closedAt);
  return (
    isFinished &&
    concerns.some(
      ({ thread }) =>
        thread.externalIssueId === externalKey ||
        thread.externalPrId === externalKey
    )
  );
};

/** The change's witness, unless it no longer stands. */
const standingWitness = async (
  trx: Db,
  { witness }: ResolutionChange,
  loop: LoopRef
): Promise<LoopWitness | null> =>
  witness && (await isWitnessStanding(trx, witness, loop)) ? witness : null;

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
        return (await standingWitness(trx, change, loop))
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
    default: {
      return null;
    }
  }
};

/** Why the Agent may not make this change by itself. Null when it may. */
const holdReason = async (
  trx: Db,
  change: LoopChange,
  loop: LoopRef
): Promise<string | null> => {
  const decided = (await trx.loopAction.where({ loopId: loop.loopId }).get())
    .filter(({ decidedByUserId }) => decidedByUserId !== null)
    .toSorted((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());
  if (
    decided.some(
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
  if (
    decided.some(
      (action) =>
        action.status === "executed" &&
        loopChangeTarget(action.change) === loopChangeTarget(change)
    )
  ) {
    return "It goes against what somebody accepted.";
  }
  if (change.kind !== "set_resolution") {
    return null;
  }
  switch (change.value) {
    case "unresolved":
    case "withdrawn": {
      return null;
    }
    case "answered":
    case "delivered": {
      return isConclusiveWitness(await standingWitness(trx, change, loop))
        ? null
        : "Neither a customer nor finished linked work confirms it.";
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
    default: {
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
    }
  }
};

/** Runs one waiting action through the gates, then executes it unless held. */
const executeAction = async (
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
  const hold = acceptedByUserId ? null : await holdReason(trx, change, loop);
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
  loop: LoopRef
): Promise<LoopActionExecution[]> => {
  const waiting = await readWaitingActions(trx, loop.loopId);
  const executions: LoopActionExecution[] = [];
  for (const action of waiting.toSorted(
    (a, b) => executionOrder(a) - executionOrder(b) || a.id.localeCompare(b.id)
  )) {
    executions.push(await executeAction(trx, action, loop));
  }
  return executions;
};

/** The loop an action is on, for the caller to check access to. */
export const requireLoopAction = async (
  db: Db,
  { actionId }: z.infer<typeof loopActionInputSchema>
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
  { decision, userId }: { decision: "accept" | "reject"; userId: string }
): Promise<{ reason: string; status: LoopActionStatus }> =>
  withLockedLoop(loopId, async (trx) => {
    const loop = { loopId, organizationId };
    // Read again: it can have changed while this waited for the loop.
    const action = await requireLoopAction(trx, { actionId });
    if (action.status !== "waiting") {
      throw errors.conflict(
        "LOOP_ACTION_CHANGED",
        "This action isn't waiting for a decision any more"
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
