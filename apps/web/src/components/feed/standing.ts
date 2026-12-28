/**
 * Where a loop stands for the person reading the feed. Computed from the loop
 * every time and never stored, so a card can't drift from what is true. See
 * README.md for the table.
 */

import { undoneEntryIds } from "@workspace/schemas/loop-history";
import type { LoopHistoryEntry } from "@workspace/schemas/loop-history";
import {
  isLoopOpen,
  isLoopReply,
  LATE_RUN_MS,
  loopAsk,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type { LoopAsk } from "@workspace/schemas/loops";

import { customerOf, messagesOf } from "./feed-loop";
import type { FeedLoop, FeedThread } from "./feed-loop";
import { personBehind } from "./history";

export type Standing =
  | { ask: LoopAsk; kind: "needs_you" }
  /** Replies are on their way, and can still be stopped until then. */
  | { actionIds: string[]; kind: "sending"; sendAt: Date }
  | { kind: "agent_on_it" }
  | { kind: "snoozed"; until: Date }
  /** What took it off the reader's hands, whoever did it. */
  | { at: Date; entry: LoopHistoryEntry; kind: "done" };

export const FEED_GROUPS = [
  { id: "needs_you", isFolded: false, label: "Needs you" },
  { id: "agent_on_it", isFolded: false, label: "Agent's on it" },
  { id: "snoozed", isFolded: true, label: "Snoozed" },
  { id: "done", isFolded: true, label: "Done" },
] as const;
export type FeedGroupId = (typeof FEED_GROUPS)[number]["id"];

/** A reply that is on its way stays in place, so nothing jumps under Undo. */
export const groupOf = ({ kind }: Standing): FeedGroupId =>
  kind === "sending" ? "needs_you" : kind;

const DONE_FOR_MS = 7 * 24 * 60 * 60_000;

/** The last thing that `matches`, unless it is too long ago to show. */
const lastDone = (
  loop: FeedLoop,
  now: Date,
  matches: (entry: LoopHistoryEntry) => boolean
): Standing | null => {
  const undone = undoneEntryIds(loop.history);
  const last = loop.history
    .filter(({ entry, id }) => !undone.has(id) && matches(entry))
    .toSorted((a, b) => (a.id < b.id ? 1 : -1))[0];
  return last && now.getTime() - last.happenedAt.getTime() < DONE_FOR_MS
    ? { at: last.happenedAt, entry: last.entry, kind: "done" }
    : null;
};

/** What can close a loop: what a teammate did on it, or its resolution. */
const hasClosed = (loop: FeedLoop, entry: LoopHistoryEntry): boolean =>
  entry.type === "action_executed"
    ? isLoopReply(entry.change) ||
      (entry.change.kind === "set_resolution" &&
        entry.change.to !== "unresolved")
    : entry.type === "team_replied" && personBehind(loop, entry) !== null;

/**
 * Whether the customer was answered from this loop a moment ago, and the Agent
 * still has to read that. Until then they look like they wait for a reply.
 */
const isJustAnswered = (
  loop: FeedLoop,
  { id: concernId, thread }: FeedLoop["concerns"][number],
  now: Date
): boolean =>
  loop.actions.some(
    ({ change, messageId, updatedAt }) =>
      isLoopReply(change) &&
      change.concernId === concernId &&
      messageId !== null &&
      messagesOf(thread).at(-1)?.id === messageId &&
      thread.agentReadMessageId !== messageId &&
      now.getTime() - updatedAt.getTime() < LATE_RUN_MS
  );

/** Null when the reader has nothing to do with it (any more). */
export const standingOf = (
  loop: FeedLoop,
  { now, userId }: { now: Date; userId: string }
): Standing | null => {
  if (loop.ownerUserId !== userId) {
    // Whoever handed it over still sees that they did.
    return lastDone(
      loop,
      now,
      (entry) => entry.type === "owner_changed" && entry.userId === userId
    );
  }
  if (loop.notNeededAt) {
    return lastDone(loop, now, ({ type }) => type === "marked_not_needed");
  }
  const isOpen = isLoopOpen({
    ...loop,
    concerns: loop.concerns.map((concern) =>
      isJustAnswered(loop, concern, now)
        ? { ...concern, state: "current" }
        : concern
    ),
  });
  if (!isOpen) {
    return lastDone(loop, now, (entry) => hasClosed(loop, entry));
  }

  const onTheirWay = loop.actions.filter(
    ({ sendAt, status }) => status === "waiting" && sendAt
  );
  const [first] = onTheirWay;
  if (first?.sendAt) {
    return {
      actionIds: onTheirWay.map(({ id }) => id),
      kind: "sending",
      sendAt: first.sendAt,
    };
  }
  if (loop.snoozedUntil && loop.snoozedUntil > now) {
    return { kind: "snoozed", until: loop.snoozedUntil };
  }
  const concerns = loop.concerns.filter(
    (concern) => !isJustAnswered(loop, concern, now)
  );
  const ask = loopAsk({ ...loop, concerns }, now);
  return ask ? { ask, kind: "needs_you" } : { kind: "agent_on_it" };
};

/** The first message of the customer that nobody on the team has answered. */
const waitsSince = (thread: FeedThread): number => {
  const messages = messagesOf(thread);
  const answered = messages.findLastIndex(({ author }) => author.userId);
  const customer = customerOf(thread);
  const first =
    messages
      .slice(answered + 1)
      .find(({ authorId }) => authorId === customer.id) ?? messages.at(-1);
  return (first?.createdAt ?? thread.createdAt).getTime();
};

const PRIORITIES = ["urgent", "high", "medium", "low"];

/** How "Needs you" is ordered, lowest first: by priority, then the longest wait. */
const urgencyOf = (loop: FeedLoop): number[] => {
  const priority = PRIORITIES.indexOf(loop.priority ?? "");
  const owed = loop.concerns.filter(
    ({ state, thread }) => state === "owed" && !thread.deletedAt
  );
  return [
    priority === -1 ? PRIORITIES.length : priority,
    Math.min(
      ...(owed.length > 0 ? owed : withoutDeletedThreads(loop.concerns)).map(
        ({ thread }) => waitsSince(thread)
      )
    ),
  ];
};

export interface FeedItem {
  loop: FeedLoop;
  standing: Standing;
}

const compareNumbers = (a: number[], b: number[]): number => {
  for (const [index, value] of a.entries()) {
    const difference = value - (b[index] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
};

const sortKey = ({ loop, standing }: FeedItem): number[] => {
  switch (standing.kind) {
    case "needs_you":
    case "sending": {
      return urgencyOf(loop);
    }
    case "snoozed": {
      return [standing.until.getTime()];
    }
    case "done": {
      return [-standing.at.getTime()];
    }
    default: {
      return [loop.createdAt.getTime()];
    }
  }
};

/** Every loop that stands somewhere for the reader, by group and in order. */
export const groupLoops = (
  loops: readonly FeedLoop[],
  reader: { now: Date; userId: string }
): Record<FeedGroupId, FeedItem[]> => {
  const groups: Record<FeedGroupId, FeedItem[]> = {
    agent_on_it: [],
    done: [],
    needs_you: [],
    snoozed: [],
  };
  for (const loop of loops) {
    const standing = standingOf(loop, reader);
    if (standing) {
      groups[groupOf(standing)].push({ loop, standing });
    }
  }
  for (const items of Object.values(groups)) {
    items.sort((a, b) => compareNumbers(sortKey(a), sortKey(b)));
  }
  return groups;
};
