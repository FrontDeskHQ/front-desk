import type { defineOptimisticMutations } from "@live-state/sync/client";
import type { LoopHistoryEntry } from "@workspace/schemas/loop-history";
import { isLoopReply, UNDO_SEND_MS } from "@workspace/schemas/loops";
import type { LoopReply } from "@workspace/schemas/loops";
import type { Router } from "api/router";
import type { schema } from "api/schema";
import { ulid } from "ulid";

import type { WindowWithCachedSession } from "~/routes/app/route";

type Mutations = Parameters<
  typeof defineOptimisticMutations<Router, typeof schema>
>[0];
type LoopMutations = NonNullable<Mutations["loop"]>;
type Storage = Parameters<NonNullable<LoopMutations["assign"]>>[0]["storage"];

const readerId = (): string | null =>
  (window as WindowWithCachedSession).cachedSession?.user.id ?? null;

/** The feed reads who did what from the history, so a move needs its entry. */
const record = (
  storage: Storage,
  loopId: string,
  entryBy: (userId: string) => LoopHistoryEntry
): void => {
  const loop = storage.loop.where({ id: loopId }).get()[0];
  const userId = readerId();
  if (!loop || !userId) {
    return;
  }
  const now = new Date();
  storage.loopHistoryEntry.insert({
    createdAt: now,
    entry: entryBy(userId),
    happenedAt: now,
    id: ulid().toLowerCase(),
    loopId,
    organizationId: loop.organizationId,
  });
};

const decide = (
  storage: Storage,
  actionId: string,
  decision: "accept" | "reject"
): void => {
  const action = storage.loopAction.where({ id: actionId }).get()[0];
  const loop = action && storage.loop.where({ id: action.loopId }).get()[0];
  if (!action || !loop) {
    return;
  }
  const { change, loopId } = action;
  const now = new Date();
  storage.loopAction.update(actionId, {
    status: decision === "accept" ? "executed" : "rejected",
    updatedAt: now,
  });

  if (decision === "accept" && change.kind === "set_title") {
    storage.loop.update(loopId, { title: change.to, updatedAt: now });
  }
  if (decision === "accept" && change.kind === "set_priority") {
    storage.loop.update(loopId, { priority: change.to, updatedAt: now });
  }
  if (decision === "accept" && change.kind === "set_resolution") {
    storage.loop.update(loopId, {
      blocker: null,
      resolution: change.to,
      updatedAt: now,
    });
  }
  record(storage, loopId, (userId) =>
    decision === "accept"
      ? {
          actionId,
          before: {},
          change,
          followed: [],
          type: "action_executed",
          userId,
        }
      : { actionId, change, followed: [], type: "action_rejected", userId }
  );
};

const onTheirWay = (storage: Storage, loopId: string) =>
  storage.loopAction
    .where({ loopId, status: "waiting" })
    .get()
    .filter(({ sendAt }) => sendAt);

/** What a move on a loop looks like before the API has answered. */
export const loopMutations: LoopMutations = {
  assign: ({ input: { loopId, ownerUserId }, storage }) => {
    const before =
      storage.loop.where({ id: loopId }).get()[0]?.ownerUserId ?? null;
    storage.loop.update(loopId, { ownerUserId });
    record(storage, loopId, (userId) => ({
      before,
      ownerUserId,
      type: "owner_changed",
      userId,
    }));
  },
  cancelSend: ({ input: { loopId }, storage }) => {
    for (const { id } of onTheirWay(storage, loopId)) {
      storage.loopAction.update(id, { sendAt: null });
    }
  },
  markNotNeeded: ({ input: { loopId }, storage }) => {
    storage.loop.update(loopId, { notNeededAt: new Date() });
    record(storage, loopId, (userId) => ({
      before: { concerns: {} },
      rejected: [],
      type: "marked_not_needed",
      userId,
    }));
  },
  send: ({ input: { loopId, replies }, storage }) => {
    const now = new Date();
    const loop = storage.loop.where({ id: loopId }).get()[0];
    const sendAt = new Date(now.getTime() + UNDO_SEND_MS);
    for (const { actionId, concernId, text } of replies) {
      const existing = storage.loopAction.where({ id: actionId }).get()[0];
      if (existing && isLoopReply(existing.change)) {
        storage.loopAction.update(actionId, {
          change: { ...existing.change, draft: text },
          sendAt,
        });
      } else if (loop) {
        const change: LoopReply = {
          concernId,
          draft: text,
          kind: "reply",
          missing: null,
          sources: [],
        };
        storage.loopAction.insert({
          change,
          createdAt: now,
          createdByUserId: readerId(),
          decidedByUserId: null,
          dependsOnActionId: null,
          editedAt: null,
          editedByUserId: null,
          id: actionId,
          loopId,
          messageId: null,
          organizationId: loop.organizationId,
          reason: "",
          sendAt,
          status: "waiting",
          updatedAt: now,
        });
      }
    }
  },
  snooze: ({ input: { loopId, until }, storage }) => {
    const snoozedUntil = until ? new Date(until as string | Date) : null;
    const before = storage.loop.where({ id: loopId }).get()[0]?.snoozedUntil;
    storage.loop.update(loopId, { snoozedUntil });
    record(storage, loopId, (userId) => ({
      before: before?.toISOString() ?? null,
      type: "snoozed",
      until: snoozedUntil?.toISOString() ?? null,
      userId,
    }));
  },
};

export const loopActionMutations: NonNullable<Mutations["loopAction"]> = {
  accept: ({ input: { actionId }, storage }) =>
    decide(storage, actionId, "accept"),
  reject: ({ input: { actionId }, storage }) =>
    decide(storage, actionId, "reject"),
};
