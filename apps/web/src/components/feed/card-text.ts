import {
  isLoopReply,
  loopAskKey,
  withoutDeletedThreads,
} from "@workspace/schemas/loops";
import type { LoopAsk, LoopCard } from "@workspace/schemas/loops";

import { changeWords } from "./changes";
import {
  customerOf,
  customerOfConcern,
  firstName,
  nameList,
} from "./feed-loop";
import type { FeedAction, FeedAuthor, FeedData, FeedLoop } from "./feed-loop";
import { describeEntry } from "./history";
import type { Standing } from "./standing";
import { untilWords } from "./times";

export type CardText = Omit<LoopCard, "askKey">;

const capitalize = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

const mention = ({ id, name }: FeedAuthor): string =>
  `@{person:${id}|${firstName(name)}}`;

const mentions = (loop: FeedLoop, concernIds: readonly string[]): string => {
  const people = new Map(
    concernIds.flatMap((id) => {
      const customer = customerOfConcern(loop, id);
      return customer ? [[customer.id, customer] as const] : [];
    })
  );
  return nameList([...people.values()].map(mention)) || "the customer";
};

/** Whose concerns the question is about. Everyone's, when it is about the loop. */
const askedAbout = (loop: FeedLoop, ask: LoopAsk): string[] => {
  switch (ask.kind) {
    case "send_replies": {
      return ask.actionIds.flatMap((actionId) => {
        const change = loop.actions.find(({ id }) => id === actionId)?.change;
        return change && isLoopReply(change) ? [change.concernId] : [];
      });
    }
    case "write_reply": {
      return ask.concernIds;
    }
    case "decide": {
      return withoutDeletedThreads(loop.concerns).map(({ id }) => id);
    }
    default: {
      return ask satisfies never;
    }
  }
};

/** The question in plain words, as an instruction without its period. */
const plainMove = (loop: FeedLoop, ask: LoopAsk): string => {
  switch (ask.kind) {
    case "send_replies": {
      const to = askedAbout(loop, ask);
      return `Send ${mentions(loop, to)} the drafted ${to.length > 1 ? "replies" : "reply"}`;
    }
    case "write_reply": {
      return `Write ${mentions(loop, ask.concernIds)} a reply`;
    }
    case "decide": {
      const change = decisionOf(loop, ask)?.change;
      return change && !isLoopReply(change)
        ? capitalize(changeWords(loop, change).infinitive)
        : "Decide about it";
    }
    default: {
      return ask satisfies never;
    }
  }
};

export const decisionOf = (
  loop: FeedLoop,
  ask: LoopAsk
): FeedAction | undefined =>
  ask.kind === "decide"
    ? loop.actions.find(({ id }) => id === ask.actionId)
    : undefined;

/**
 * What the Agent wrote for this very question. When it hasn't written that yet,
 * the plain facts: its words for another question could sit next to a button
 * that does something else.
 */
export const cardTextOf = (loop: FeedLoop, ask: LoopAsk): CardText => {
  if (loop.card?.askKey === loopAskKey(ask, loop.actions)) {
    return loop.card;
  }
  const move = plainMove(loop, ask);
  return {
    ask: `${move}?`,
    lead: `${capitalize(mentions(loop, askedAbout(loop, ask)))}: ${loop.title}.`,
    move: `${move}.`,
    now: "",
  };
};

/** What the main button of a decision says. */
export const decisionLabel = (loop: FeedLoop, action: FeedAction): string => {
  const { change } = action;
  switch (change.kind) {
    case "set_title": {
      return "Rename it";
    }
    case "set_priority": {
      return `Set to ${change.to}`;
    }
    case "add_label": {
      return "Add label";
    }
    case "remove_label": {
      return "Remove label";
    }
    case "set_resolution": {
      return capitalize(changeWords(loop, change).infinitive.split(",")[0]);
    }
    default: {
      return "Approve";
    }
  }
};

/** Why nothing is asked of the reader. */
const agentLine = (loop: FeedLoop): string => {
  if (loop.pendingSince) {
    return "Working out what's new.";
  }
  if (loop.resolution === "unresolved" && loop.blocker === "engineering") {
    return "Waiting on engineering.";
  }
  if (loop.resolution === "unresolved" && loop.blocker === "customer") {
    const waiting = withoutDeletedThreads(loop.concerns)
      .filter(({ state }) => state !== "withdrawn")
      .map(({ thread }) => firstName(customerOf(thread).name));
    return `Waiting on ${nameList([...new Set(waiting)])}.`;
  }
  return "Nothing to do right now.";
};

/** What is happening on a loop that asks nothing, or how it ended. */
export const quietLine = (
  loop: FeedLoop,
  standing: Standing,
  data: FeedData
): string => {
  switch (standing.kind) {
    case "snoozed": {
      return `Until ${untilWords(standing.until)}.`;
    }
    case "done": {
      const { actor, text } = describeEntry(loop, standing.entry, data);
      return `${actor} ${text}.`;
    }
    default: {
      return agentLine(loop);
    }
  }
};
