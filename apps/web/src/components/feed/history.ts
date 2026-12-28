import { undoneEntryIds } from "@workspace/schemas/loop-history";
import type { LoopHistoryEntry } from "@workspace/schemas/loop-history";
import {
  customerUpdateTypeSchema,
  isLoopReply,
} from "@workspace/schemas/loops";
import type { LoopChange } from "@workspace/schemas/loops";

import { changeWords, customerName } from "./changes";
import { firstName, nameList, threadsOf } from "./feed-loop";
import type { FeedData, FeedLoop } from "./feed-loop";
import { untilWords } from "./times";

/** One line of the timeline: "<actor> <text>". */
export interface HistoryLine {
  /** For a merged line, when the last of them happened. */
  at: Date;
  actor: string;
  id: string;
  /** Doesn't move the story, so it folds where it happened. */
  isMinor: boolean;
  /** What it merges, when it is more than one. */
  parts: HistoryLine[];
  text: string;
}

type EntryRow = FeedLoop["history"][number];
type CustomerUpdate = (typeof customerUpdateTypeSchema.options)[number];

const AGENT = "The Agent";

/** An actor that doesn't open the sentence. */
export const inSentence = (actor: string): string =>
  actor.replace(/^(?:The|You)\b/, (word) => word.toLowerCase());

const isCustomerUpdate = (
  type: LoopHistoryEntry["type"]
): type is CustomerUpdate => customerUpdateTypeSchema.safeParse(type).success;

const actorNames = (loop: FeedLoop, { members, userId }: FeedData) => {
  const nameOf = (id: string): string =>
    id === userId ? "You" : (members.get(id)?.name ?? "Somebody");
  return {
    nameOf,
    ofMessage: (messageId: string): string => {
      for (const { thread } of loop.concerns) {
        const author = thread?.messages.find(
          ({ id }) => id === messageId
        )?.author;
        if (author) {
          return author.userId ? nameOf(author.userId) : author.name;
        }
      }
      return "Somebody";
    },
  };
};

const did = (loop: FeedLoop, change: LoopChange): string =>
  isLoopReply(change)
    ? `replied to ${customerName(loop, change.concernId)}`
    : changeWords(loop, change).past;

const didNot = (loop: FeedLoop, change: LoopChange): string =>
  isLoopReply(change)
    ? `turned down the draft to ${customerName(loop, change.concernId)}`
    : `decided not to ${changeWords(loop, change).infinitive}`;

const draftOf = (loop: FeedLoop, actionId: string): string => {
  const change = loop.actions.find(({ id }) => id === actionId)?.change;
  return change && isLoopReply(change)
    ? `the draft to ${customerName(loop, change.concernId)}`
    : "the draft";
};

/** Who did it, and what, for one entry. */
export const describeEntry = (
  loop: FeedLoop,
  entry: LoopHistoryEntry,
  data: FeedData
): { actor: string; text: string } => {
  const { nameOf, ofMessage } = actorNames(loop, data);
  switch (entry.type) {
    case "action_executed": {
      return {
        actor: entry.userId ? nameOf(entry.userId) : AGENT,
        text: did(loop, entry.change),
      };
    }
    case "action_rejected": {
      return { actor: nameOf(entry.userId), text: didNot(loop, entry.change) };
    }
    case "action_withdrawn": {
      const { change } = entry;
      return {
        actor: AGENT,
        text: isLoopReply(change)
          ? `withdrew the draft to ${customerName(loop, change.concernId)}`
          : `no longer suggests to ${changeWords(loop, change).infinitive}`,
      };
    }
    case "send_stopped": {
      const to = isLoopReply(entry.change)
        ? ` to ${customerName(loop, entry.change.concernId)}`
        : "";
      const by = entry.userId === data.userId ? "Your" : "A";
      return {
        actor: `${by} reply${to}`,
        text: `wasn't sent. ${entry.reason}`,
      };
    }
    case "draft_edited": {
      return {
        actor: nameOf(entry.userId),
        text: `changed ${draftOf(loop, entry.actionId)}`,
      };
    }
    case "owner_changed": {
      const to =
        entry.ownerUserId === data.userId ? "you" : nameOf(entry.ownerUserId);
      return { actor: nameOf(entry.userId), text: `assigned it to ${to}` };
    }
    case "snoozed": {
      return {
        actor: nameOf(entry.userId),
        text: entry.until
          ? `snoozed it until ${untilWords(entry.until)}`
          : "ended the snooze",
      };
    }
    case "marked_not_needed": {
      return { actor: nameOf(entry.userId), text: "marked it as not needed" };
    }
    case "undone": {
      const undone = loop.history.find(({ id }) => id === entry.entryId);
      const what = undone && describeEntry(loop, undone.entry, data);
      return {
        actor: nameOf(entry.userId),
        text: what
          ? `undid that ${inSentence(what.actor)} ${what.text}`
          : "undid the last change",
      };
    }
    default: {
      return { actor: ofMessage(entry.messageId), text: entry.text };
    }
  }
};

/** Bookkeeping, and whatever was taken back. A fixed list, not a judgment. */
const isMinor = (
  { entry, id }: EntryRow,
  undone: ReadonlySet<string>
): boolean => {
  if (undone.has(id)) {
    return true;
  }
  switch (entry.type) {
    case "action_executed": {
      return (
        entry.userId === null &&
        !isLoopReply(entry.change) &&
        entry.change.kind !== "set_resolution"
      );
    }
    case "action_withdrawn":
    case "draft_edited":
    case "undone": {
      return true;
    }
    default: {
      return false;
    }
  }
};

const mergedText = (type: CustomerUpdate, title: string): string => {
  switch (type) {
    case "customer_reported": {
      return `wrote about “${title}”`;
    }
    case "customer_added_details": {
      return "added details";
    }
    case "customer_said_not_fixed": {
      return "said it isn't fixed";
    }
    case "customer_asked_for_update": {
      return "asked for an update";
    }
    case "customer_confirmed_fixed": {
      return "confirmed that it works";
    }
    case "customer_withdrew": {
      return "said they don't need it anymore";
    }
    default: {
      return type satisfies never;
    }
  }
};

/**
 * The loop's history as the timeline shows it, oldest first. When customers did
 * the same thing one after the other, it is one line; what only folds in
 * between doesn't break that up. The entries themselves are never merged.
 */
export const historyOf = (loop: FeedLoop, data: FeedData): HistoryLine[] => {
  const undone = undoneEntryIds(loop.history);
  const rows = loop.history.toSorted(
    (a, b) =>
      a.happenedAt.getTime() - b.happenedAt.getTime() || (a.id < b.id ? -1 : 1)
  );

  const lines: HistoryLine[] = [];
  let last: { line: HistoryLine; type: string } | undefined;
  for (const row of rows) {
    const { entry, happenedAt: at, id } = row;
    const line: HistoryLine = {
      ...describeEntry(loop, entry, data),
      at,
      id,
      isMinor: isMinor(row, undone),
      parts: [],
    };
    if (line.isMinor) {
      lines.push(line);
      continue;
    }
    if (isCustomerUpdate(entry.type) && last?.type === entry.type) {
      const merged: HistoryLine = last.line;
      merged.parts = [
        ...(merged.parts.length > 0 ? merged.parts : [{ ...merged }]),
        line,
      ];
      merged.at = at;
      merged.actor = nameList([
        ...new Set(merged.parts.map(({ actor }) => firstName(actor))),
      ]);
      merged.text = mergedText(entry.type, loop.title);
      continue;
    }
    lines.push(line);
    last = { line, type: entry.type };
  }
  return lines;
};

/** The teammate who did it, or who wrote the message behind it. */
export const personBehind = (
  loop: FeedLoop,
  entry: LoopHistoryEntry
): string | null => {
  switch (entry.type) {
    case "action_executed":
    case "action_rejected":
    case "marked_not_needed":
    case "owner_changed": {
      return entry.userId;
    }
    case "team_replied": {
      const message = threadsOf(loop)
        .flatMap(({ messages }) => messages)
        .find(({ id }) => id === entry.messageId);
      return message?.author.userId ?? null;
    }
    default: {
      return null;
    }
  }
};
