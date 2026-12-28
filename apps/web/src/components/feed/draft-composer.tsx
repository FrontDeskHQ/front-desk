/**
 * The draft composer on the expanded needs-you card.
 *
 * - Says where the message goes in the platform's color and a sentence:
 *   "Reply to Lena in #1832". A reply always goes to the customer's thread.
 * - Several customers have one draft each ("N of M"). The strip above the
 *   frame picks whose draft you edit; any can be left out, and the main move
 *   follows ("Send all 3" → "Send 2").
 * - A draft saves while you type. What you write yourself is kept until it is
 *   sent, also when you close the card.
 * - Reject turns down the draft you are looking at. Whoever still waits is then
 *   yours to answer.
 * - When the Agent drafts another reply than the one you wrote over, yours
 *   stays, and the card offers the new one.
 * - The editor is the thread reply composer's (`EditorInput`): the same
 *   formatting menu on selection, and Mod-Enter sends.
 *
 * LOCKED to "chrome with a sentence" (2026-12-16), chosen in the UI Studio
 * (Blocks → Composer explorations). Replaces the To pills of 2026-12-15.
 */

import { Link } from "@tanstack/react-router";
import {
  Composer,
  ComposerAvatar,
  ComposerBand,
  ComposerBody,
  ComposerCard,
  ComposerChannelIcon,
  ComposerFooter,
  ComposerInput,
  ComposerSentence,
  ComposerSentencePart,
} from "@workspace/ui/components/blocks/composer";
import type { ComposerChannel } from "@workspace/ui/components/blocks/composer";
import type { JSONContent } from "@workspace/ui/components/blocks/tiptap";
import { Editor } from "@workspace/ui/components/blocks/tiptap";
import { ActionButton } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { parse } from "@workspace/utils/md-tiptap";
import { stringify } from "@workspace/utils/tiptap-md";
import { useEffect, useRef, useState } from "react";

import { buildThreadParam } from "~/utils/thread";

import type { FeedAction, FeedLoop, FeedThread } from "./feed-loop";
import { movesFor } from "./moves";
import type { Moves } from "./moves";
import {
  forgetTyped,
  isOverNewDraft,
  keepTyped,
  textOf,
  toSend,
} from "./replies";
import type { Reply } from "./replies";

const SAVE_AFTER_MS = 600;

/** Without the space somebody has just typed, which Markdown would escape. */
const toMarkdown = (content: JSONContent[]): string =>
  stringify(content).replace(/(?:&#x20;|\s)+$/, "");

/** Saves a draft a moment after the last key, or when the card closes. */
const useSaveDraft = (moves: Moves) => {
  const pending = useRef(new Map<string, () => Promise<unknown>>());
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    const saves = [...pending.current.values()];
    pending.current.clear();
    saving.current = Promise.all([
      saving.current,
      ...saves.map((save) => save()),
    ]);
    return saving.current;
  };
  const flushLatest = useRef(flush);
  useEffect(() => {
    flushLatest.current = flush;
  });
  useEffect(() => () => void flushLatest.current(), []);
  return {
    drop: (concernId: string) => pending.current.delete(concernId),
    /** Done when everything typed so far is saved. */
    flush,
    save: ({ action, concernId }: Reply, text: string) => {
      if (!action || !text.trim()) {
        pending.current.delete(concernId);
        return;
      }
      pending.current.set(concernId, () => moves.saveDraft(action.id, text));
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS);
    },
  };
};

const sendLabel = (sending: Reply[], replies: Reply[]): string => {
  const [only] = sending;
  if (replies.length <= 1 || !only) {
    return "Send";
  }
  if (sending.length === 1) {
    return `Send to ${only.name}`;
  }
  return sending.length === replies.length
    ? `Send all ${sending.length}`
    : `Send ${sending.length}`;
};

export function DraftComposer({
  isClosing,
  loop,
  replies,
}: {
  /** Sending all of them, as they are, also closes the loop. */
  isClosing: boolean;
  loop: FeedLoop;
  replies: Reply[];
}) {
  const moves = movesFor(loop);
  const drafts = useSaveDraft(moves);
  const [currentId, setCurrentId] = useState(replies[0]?.concernId);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  // The editor each draft was changed in, which has to stay the same one.
  const [edited, setEdited] = useState<ReadonlyMap<string, string>>(new Map());
  // What was typed lives outside React, for it to outlive the card.
  const [, setVersion] = useState(0);
  const [restarts, setRestarts] = useState(0);
  const [isSending, setIsSending] = useState(false);

  const reply =
    replies.find(({ concernId }) => concernId === currentId) ?? replies[0];
  if (!reply) {
    return null;
  }
  const { action, concernId, thread } = reply;
  const isLeftOut = leftOut.has(concernId);
  const sending = replies.filter(
    (each) => !leftOut.has(each.concernId) && textOf(each).trim()
  );
  // In other words it can mean something else, so the Agent reads it first.
  const closes =
    isClosing &&
    sending.length === replies.length &&
    sending.every((each) => textOf(each).trim() === each.draft.trim());
  const hold = sending.find((each) => each.hold)?.hold;
  const isDisabled = sending.length === 0 || Boolean(hold) || isSending;

  const send = async () => {
    if (isDisabled) {
      return;
    }
    setIsSending(true);
    // So a save never arrives after the reply went, and a failed send loses nothing.
    await drafts.flush();
    const isSent = await moves.send(
      sending.map((each) => toSend(each, textOf(each)))
    );
    if (isSent) {
      for (const each of sending) {
        forgetTyped(each);
      }
    }
    setIsSending(false);
  };

  /** Drops what they typed for this customer, and shows the draft there is. */
  const startOver = () => {
    forgetTyped(reply);
    setEdited((before) => {
      const others = new Map(before);
      others.delete(concernId);
      return others;
    });
    setRestarts((n) => n + 1);
  };

  const reject = async (draft: FeedAction) => {
    drafts.drop(concernId);
    if (await moves.reject(draft)) {
      startOver();
    }
  };

  const toggle = () => {
    const next = new Set(leftOut);
    if (!next.delete(concernId)) {
      next.add(concernId);
    }
    setLeftOut(next);
  };

  const channel = channelOf(thread);
  // The Agent can still change a draft that nobody touched: that starts over.
  const editorKey =
    edited.get(concernId) ??
    `${concernId}:${action?.updatedAt.getTime() ?? "new"}:${restarts}`;

  return (
    <div className="flex flex-col gap-2">
      {replies.length > 1 && (
        <PeopleStrip
          current={concernId}
          leftOut={leftOut}
          onSelect={setCurrentId}
          replies={replies}
        />
      )}
      <Composer channel={channel}>
        <ComposerBand>
          <ComposerChannelIcon channel={channel} />
          <ComposerSentence className={cn(isLeftOut && "line-through")}>
            Reply to {reply.name} in{" "}
            <Link
              to="/app/threads/$id"
              params={{ id: buildThreadParam(thread) }}
              className="rounded-sm hover:text-white"
            >
              {thread.shortId === null ? "their thread" : `#${thread.shortId}`}
            </Link>
          </ComposerSentence>
          {replies.length > 1 && (
            <ComposerSentencePart
              className="ml-auto"
              hint={
                isLeftOut
                  ? `Send this one too`
                  : `Don't send this one to ${reply.name}`
              }
              onClick={toggle}
            >
              {isLeftOut ? "Include" : "Leave out"}
            </ComposerSentencePart>
          )}
        </ComposerBand>
        <ComposerCard>
          <ComposerBody className={cn(isLeftOut && "opacity-50")}>
            <Editor
              key={editorKey}
              initialValue={parse(textOf(reply))}
              onValueChange={(content) => {
                const text = toMarkdown(content);
                keepTyped(reply, text);
                setEdited((before) =>
                  new Map(before).set(concernId, editorKey)
                );
                setVersion((n) => n + 1);
                // The Agent's new draft stays until they choose.
                if (!isOverNewDraft(reply)) {
                  drafts.save(reply, text);
                }
              }}
              onSubmit={() => void send()}
            >
              <ComposerInput placeholder={`Write ${reply.name} a reply…`} />
            </Editor>
          </ComposerBody>
          {isOverNewDraft(reply) ? (
            <p className="flex gap-x-2 px-3 pb-2.5 text-foreground-secondary text-xs">
              The Agent has drafted another reply since you wrote this.
              <button
                type="button"
                onClick={startOver}
                className="underline underline-offset-2 hover:text-foreground-primary"
              >
                Use it instead
              </button>
            </p>
          ) : (
            <DraftFacts reply={reply} isEdited={edited.has(concernId)} />
          )}
          <ComposerFooter>
            {hold && (
              <span className="mr-auto truncate px-1 text-foreground-secondary text-xs">
                {hold}
              </span>
            )}
            {action && (
              <ActionButton
                size="sm"
                variant="secondary"
                disabled={isSending}
                onClick={() => void reject(action)}
              >
                {action.createdByUserId ? "Discard" : "Reject"}
              </ActionButton>
            )}
            <ActionButton
              size="sm"
              variant="primary"
              disabled={isDisabled}
              onClick={() => void send()}
            >
              {sendLabel(sending, replies)}
              {closes && " and close"}
            </ActionButton>
          </ComposerFooter>
        </ComposerCard>
      </Composer>
    </div>
  );
}

/** Where the thread came from. Everything else is written in FrontDesk. */
const channelOf = ({ externalOrigin }: FeedThread): ComposerChannel =>
  externalOrigin === "slack" || externalOrigin === "discord"
    ? externalOrigin
    : "thread";

/** What to know about a draft before sending it. */
function DraftFacts({ isEdited, reply }: { isEdited: boolean; reply: Reply }) {
  const { missing, name, sources, wasOvertaken } = reply;
  return (
    <div className="flex flex-col gap-1 px-3 pb-2.5 text-foreground-secondary text-xs empty:hidden">
      {wasOvertaken && (
        <p className="text-foreground-primary">
          {name} wrote again after this draft was changed.
        </p>
      )}
      {missing && !isEdited && <p>Not answered: {missing}</p>}
      {sources.length > 0 && (
        <p className="flex flex-wrap gap-x-2">
          From your docs:
          {sources.map(({ title, url }) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-foreground-primary"
            >
              {title}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}

/**
 * One draft per person: pick whose you edit. Left-out people are struck
 * through.
 */
function PeopleStrip({
  current,
  leftOut,
  onSelect,
  replies,
}: {
  current: string;
  leftOut: ReadonlySet<string>;
  onSelect: (concernId: string) => void;
  replies: Reply[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      {replies.map(({ concernId, customer, name, thread }) => (
        <button
          key={concernId}
          type="button"
          onClick={() => onSelect(concernId)}
          aria-pressed={concernId === current}
          className={cn(
            "flex h-6 items-center gap-1.5 rounded-full pr-2.5 pl-1 transition-colors",
            concernId === current
              ? "bg-foreground-primary/[0.07] text-foreground-primary"
              : "text-foreground-tertiary hover:text-foreground-secondary",
            leftOut.has(concernId) && "line-through"
          )}
        >
          <ComposerAvatar name={customer.name} />
          {name}
          <ComposerChannelIcon channel={channelOf(thread)} />
        </button>
      ))}
      <span className="ml-auto text-foreground-tertiary tabular-nums">
        {replies.findIndex(({ concernId }) => concernId === current) + 1} of{" "}
        {replies.length}
      </span>
    </div>
  );
}
