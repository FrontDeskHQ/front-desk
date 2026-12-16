import { fromStoredStatus } from "@workspace/schemas/signals";
import type { SetStatusAction } from "@workspace/schemas/signals";

import { errors } from "../../errors";
import { runSetThreadStatus } from "../../thread-mutations";
import {
  clearCompensateSnapshot,
  getCompensateSnapshot,
  setCompensateSnapshot,
} from "../compensate-snapshots";
import type { ActionHandler } from "../types";

const snapshotKey = (action: SetStatusAction) => `set_status:${action.status}`;

export const setStatusHandler: ActionHandler<SetStatusAction> = {
  async apply(action, ctx) {
    const thread = await ctx.db.thread.one(ctx.threadId).get();
    if (!thread || thread.organizationId !== ctx.organizationId) {
      throw errors.notFound("thread");
    }

    const previousStatus = thread.status ?? 0;
    if (previousStatus === fromStoredStatus(action.status)) {
      return;
    }

    // First-write-wins: a repeated status earlier in the same bundle must not
    // overwrite the snapshot, or rollback would restore the intermediate
    // status instead of the original.
    if (getCompensateSnapshot(ctx, snapshotKey(action)) === undefined) {
      setCompensateSnapshot(ctx, snapshotKey(action), { previousStatus });
    }

    await runSetThreadStatus(
      ctx.db,
      {
        organizationId: ctx.organizationId,
        // Reached from a thread read a human acted on, or from an autonomous
        // bundle — so provenance follows the actor, as `mark_duplicate` does.
        source: ctx.actorUserId ? "agent_read" : "autonomous",
        // A proposal stored before FRO-228 may still say Closed.
        status: fromStoredStatus(action.status),
        threadId: ctx.threadId,
      },
      {
        userId: ctx.actorUserId,
        userName: ctx.actorUserName,
      },
      { preloadedThread: thread }
    );
  },

  async compensate(action, ctx) {
    const snapshot = getCompensateSnapshot<{ previousStatus: number }>(
      ctx,
      snapshotKey(action)
    );
    if (!snapshot) {
      return;
    }

    await ctx.db.thread.update(ctx.threadId, {
      status: snapshot.previousStatus,
    });
    clearCompensateSnapshot(ctx, snapshotKey(action));
  },
};
