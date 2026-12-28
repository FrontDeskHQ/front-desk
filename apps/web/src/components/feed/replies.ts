import { isLoopReply, LATE_RUN_MS } from "@workspace/schemas/loops";
import type { LoopAsk } from "@workspace/schemas/loops";
import { ulid } from "ulid";

import { customerOf, firstName, isUnread, messagesOf } from "./feed-loop";
import type { FeedAction, FeedAuthor, FeedLoop, FeedThread } from "./feed-loop";

/** One message the reader can send from a card. */
export interface Reply {
  /** The Agent's draft, or one the reader wrote before. */
  action: FeedAction | null;
  concernId: string;
  customer: FeedAuthor;
  /** Markdown. Empty when there is no draft. */
  draft: string;
  /** Why it can't go out yet. */
  hold: string | null;
  /** What the draft leaves open. */
  missing: string | null;
  /** Their first name. */
  name: string;
  sources: { title: string; url: string }[];
  thread: FeedThread;
  /** The customer wrote after somebody changed the draft. */
  wasOvertaken: boolean;
}

/**
 * What somebody typed, by concern, until the API has it. Outlives the card, so
 * closing it loses nothing.
 */
const typed = new Map<string, { actionId: string | null; text: string }>();

/** What they typed, unless the API has it by now. */
const typedFor = ({ concernId, draft }: Reply) => {
  const mine = typed.get(concernId);
  if (mine?.text.trim() === draft.trim()) {
    typed.delete(concernId);
    return undefined;
  }
  return mine;
};

/** Whether the Agent has drafted another reply since they typed this one. */
export const isOverNewDraft = (reply: Reply): boolean => {
  const mine = typedFor(reply);
  return Boolean(
    mine?.text.trim() && reply.action && mine.actionId !== reply.action.id
  );
};

/** The text that a reply would send now. */
export const textOf = (reply: Reply): string => {
  const mine = typedFor(reply);
  const isTheirs =
    mine && (mine.actionId === reply.action?.id || mine.text.trim());
  return isTheirs ? mine.text : reply.draft;
};

export const keepTyped = (reply: Reply, text: string): void => {
  const actionId = isOverNewDraft(reply)
    ? (typedFor(reply)?.actionId ?? null)
    : (reply.action?.id ?? null);
  typed.set(reply.concernId, { actionId, text });
};

export const forgetTyped = ({ concernId }: Reply): void => {
  typed.delete(concernId);
};

/** Whether the row can send it without opening the card. */
export const isReady = (reply: Reply): boolean =>
  Boolean(
    reply.action &&
    textOf(reply).trim() &&
    !reply.hold &&
    !reply.wasOvertaken &&
    !isOverNewDraft(reply)
  );

const holdOf = (
  loop: FeedLoop,
  { action, thread }: Pick<Reply, "action" | "thread">
): string | null => {
  if (isUnread(loop, thread)) {
    return "The Agent is still reading the latest message.";
  }
  // The run can change its own draft. What a person wrote stays as it is.
  const isAgents = action !== null && !action.createdByUserId;
  if (!isAgents || !loop.pendingSince) {
    return null;
  }
  // A late run only holds back a draft that it has something new for.
  const isLate = Date.now() - loop.pendingSince.getTime() >= LATE_RUN_MS;
  return !isLate ||
    messagesOf(thread).some(({ createdAt }) => createdAt > action.updatedAt)
    ? "The Agent is still working on this."
    : null;
};

/** What the question lets the reader send. Empty when it asks something else. */
export const repliesOf = (loop: FeedLoop, ask: LoopAsk): Reply[] => {
  if (ask.kind === "decide") {
    return [];
  }
  const parts =
    ask.kind === "write_reply"
      ? ask.concernIds.map((concernId) => ({ action: null, concernId }))
      : ask.actionIds.flatMap((actionId) => {
          const action = loop.actions.find(({ id }) => id === actionId);
          return action && isLoopReply(action.change)
            ? [{ action, concernId: action.change.concernId }]
            : [];
        });
  return parts.flatMap(({ action, concernId }) => {
    const thread = loop.concerns.find(({ id }) => id === concernId)?.thread;
    if (!thread) {
      return [];
    }
    const change = action && isLoopReply(action.change) ? action.change : null;
    const editedAt = action?.editedAt;
    const customer = customerOf(thread);
    return [
      {
        action,
        concernId,
        customer,
        draft: change?.draft ?? "",
        hold: holdOf(loop, { action, thread }),
        missing: change?.missing ?? null,
        name: firstName(customer.name),
        // The docs index puts the path after a title.
        sources: (change?.sources ?? []).map(({ title, url }) => ({
          title: title.replace(/ \(\/[^)]*\)$/, ""),
          url,
        })),
        thread,
        wasOvertaken: Boolean(
          editedAt &&
          messagesOf(thread).some(
            ({ author, createdAt }) => !author.userId && createdAt > editedAt
          )
        ),
      },
    ];
  });
};

/** What `loop.send` takes. */
export const toSend = (
  { action, concernId }: Pick<Reply, "action" | "concernId">,
  text: string
) => ({ actionId: action?.id ?? ulid().toLowerCase(), concernId, text });
