/**
 * Five layouts for the COLLAPSED feed card. Prototype: pick one, delete the rest.
 *
 * Built from the app's own pieces so they read like the rest of FrontDesk:
 * the signals `ActionRow` card shell, `TreeJoin` guides, thread refs (avatar,
 * title, #id), `ActionButton`, the shared indicators, `formatRelativeTime`,
 * and the reply-draft chrome. All five render the same `CardContent`
 * (card-content.ts) and send events through the same `onEvent`, so they
 * differ only in layout and in how much they show collapsed.
 *
 *   row      Thread-list row: same anatomy as /threads, the sentence replaces
 *            the last-message line. Densest.
 *   compact  ActionRow header only. Primary action sits on the thread line.
 *   signal   Full ActionRow: header, tree-joined sentence, footer actions.
 *   draft    ActionRow plus a one-line peek at the reply draft.
 *   loop     (unasked) Sentence leads, and the threads the loop spans hang
 *            under it as a tree. The one shape a one-thread signal can't show.
 */

import type { UrgencyTier } from "@workspace/schemas/signals";
import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import {
  PriorityIndicator,
  StatusIndicator,
} from "@workspace/ui/components/indicator";
import {
  TREE_ROW_GAP_PX,
  treeContentClassName,
  TreeJoin,
  treeRowClassName,
} from "@workspace/ui/components/tree";
import { cn, formatRelativeTime } from "@workspace/ui/lib/utils";
import { AlarmClock, CircleDashed, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { ActionRow } from "~/components/signals/action-row/action-row";
import { ReplyDraftChrome } from "~/components/signals/action-row/signal-reply-draft-editor";

import { cardContent } from "./card-content";
import type { CardAction, CardContent } from "./card-content";
import type { CardEvent, CardState } from "./machine";
import type { FeedLoop, Priority, ThreadRef } from "./mock-loops";

export const COLLAPSED_VARIANTS = [
  { hint: "Thread-list row, densest", id: "row", label: "Row" },
  { hint: "Card header only", id: "compact", label: "Compact" },
  { hint: "Header, sentence, footer actions", id: "signal", label: "Signal" },
  { hint: "Signal plus a draft peek", id: "draft", label: "Draft" },
  { hint: "Unasked: threads hang under the loop", id: "loop", label: "Loop" },
] as const;

export type CollapsedVariantId = (typeof COLLAPSED_VARIANTS)[number]["id"];

export interface FeedCardProps {
  loop: FeedLoop;
  state: CardState;
  onEvent: (event: CardEvent) => void;
  selected: boolean;
  onSelect: () => void;
}

type VariantProps = FeedCardProps & { content: CardContent };

export function FeedCard({
  variant,
  ...props
}: FeedCardProps & { variant: CollapsedVariantId }) {
  const content = useCardContent(props.loop, props.state);
  const Variant = VARIANT_COMPONENTS[variant];
  return (
    <SelectableShell selected={props.selected} onSelect={props.onSelect}>
      <Variant {...props} content={content} />
      {props.state.view === "expanded" && (
        <div className="mt-2 rounded-md border border-dashed px-3 py-4 text-center text-xs text-foreground-secondary">
          Expanded view isn't designed yet
        </div>
      )}
    </SelectableShell>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

/** Re-renders every 250ms while sending, so the undo countdown ticks. */
function useCardContent(loop: FeedLoop, state: CardState): CardContent {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state.status !== "sending") {
      return;
    }
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [state.status]);
  return cardContent(loop, state, now);
}

/**
 * Click-to-select for the dev controls. A whole-card button sits under the
 * content; only the content's own buttons take clicks. The selection ring is
 * a dev affordance, not part of the design.
 */
function SelectableShell({
  selected,
  onSelect,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative rounded-md outline-offset-2",
        selected &&
          "outline outline-1 outline-dashed outline-foreground-tertiary"
      )}
    >
      <button
        type="button"
        aria-label="Select card"
        onClick={onSelect}
        className="absolute inset-0 rounded-md outline-none"
      />
      <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
}

const PRIORITY_NUMBER: Record<Priority, number> = {
  high: 3,
  low: 1,
  medium: 2,
  urgent: 3,
};

const PRIORITY_TIER: Record<Priority, UrgencyTier> = {
  high: "orange",
  low: "yellow",
  medium: "yellow",
  urgent: "red",
};

/** Open for live loops, resolved once closed. Mirrors the thread's status. */
function threadStatus(state: CardState): number {
  return state.status === "handled" || state.status === "done" ? 2 : 0;
}

function ThreadRefInline({ thread }: { thread: ThreadRef }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm">
      <Avatar variant="user" size="md" fallback={thread.customer.name} />
      <span className="truncate text-foreground-primary">{thread.title}</span>
      <span className="shrink-0 tabular-nums text-foreground-secondary">
        #{thread.shortId}
      </span>
    </span>
  );
}

function firstThread(loop: FeedLoop): ThreadRef {
  const thread = loop.threads[0];
  if (!thread) {
    throw new Error(`Loop ${loop.id} has no threads`);
  }
  return thread;
}

/** "+2 threads" when a loop spans more than one of your threads. */
function MoreThreads({ loop }: { loop: FeedLoop }) {
  const more = loop.threads.length - 1;
  if (more <= 0) {
    return null;
  }
  return (
    <ActionRow.Meta>
      +{more} {more === 1 ? "thread" : "threads"}
    </ActionRow.Meta>
  );
}

function Time({ loop }: { loop: FeedLoop }) {
  return (
    <ActionRow.Meta>
      {formatRelativeTime(new Date(loop.waitingSince))}
    </ActionRow.Meta>
  );
}

/** The status line (sending in 4s, snoozed until…, you sent it…). */
function Note({ content }: { content: CardContent }) {
  if (!content.note) {
    return null;
  }
  return (
    <span
      className={cn(
        "mr-auto text-xs",
        content.note.tone === "progress"
          ? "text-foreground-primary"
          : "text-foreground-secondary"
      )}
    >
      {content.note.text}
    </span>
  );
}

function fire(onEvent: (e: CardEvent) => void, action: CardAction) {
  return () => onEvent(action.event);
}

/** Footer buttons: quiet actions as secondary, the primary as primary. */
function FooterButtons({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  return (
    <>
      {content.actions
        .filter((a) => a.id !== "snooze" && a.id !== "not-needed")
        .map((action) => (
          <ActionButton
            key={action.id}
            size="sm"
            variant={action.emphasis === "primary" ? "primary" : "secondary"}
            onClick={fire(onEvent, action)}
          >
            {action.label}
          </ActionButton>
        ))}
    </>
  );
}

/** Top-right icon actions, like the signal card's dismiss. */
function IconActions({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  const snooze = content.actions.find((a) => a.id === "snooze");
  const notNeeded = content.actions.find((a) => a.id === "not-needed");
  return (
    <>
      {snooze && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip="Snooze until tomorrow 9am"
          onClick={fire(onEvent, snooze)}
        >
          <AlarmClock className="size-3.5" />
        </ActionButton>
      )}
      {notNeeded && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip="Not needed"
          onClick={fire(onEvent, notNeeded)}
        >
          <X className="size-3.5" />
        </ActionButton>
      )}
    </>
  );
}

/** Thread line → tree-joined sentence, the signal card's header anatomy. */
function ThreadLineWithSentence({
  loop,
  content,
  trailing,
}: {
  loop: FeedLoop;
  content: CardContent;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <div
        className={cn(
          "flex min-h-8 w-full items-center gap-2 text-sm",
          trailing ? "" : "pr-16"
        )}
      >
        <ThreadRefInline thread={firstThread(loop)} />
        <MoreThreads loop={loop} />
        <Time loop={loop} />
        {trailing && (
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {trailing}
          </div>
        )}
      </div>
      <div className={cn(treeRowClassName, "items-start")}>
        <TreeJoin
          isLast
          stretchStart={TREE_ROW_GAP_PX}
          className="h-8 self-start"
        />
        <div className={cn(treeContentClassName, "items-start")}>
          <span
            className={cn(
              "text-sm",
              content.isActionable
                ? "text-foreground-primary"
                : "text-foreground-secondary"
            )}
          >
            {content.headline}
          </span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Row — thread-list anatomy
// ---------------------------------------------------------------------------

function RowVariant({ loop, state, content, onEvent }: VariantProps) {
  const thread = firstThread(loop);
  return (
    <div className="group/row flex flex-col gap-2 rounded-md p-3 hover:bg-muted">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-sm tabular-nums text-foreground-secondary">
            #{thread.shortId}
          </span>
          <Avatar variant="user" size="md" fallback={thread.customer.name} />
          <span className="truncate">{thread.title}</span>
          <MoreThreads loop={loop} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PriorityIndicator priority={PRIORITY_NUMBER[loop.priority]} />
          <StatusIndicator status={threadStatus(state)} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {content.note ? `${content.note.text} · ` : ""}
          {content.headline}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <span className="text-muted-foreground group-hover/row:hidden">
            {formatRelativeTime(new Date(loop.waitingSince))}
          </span>
          <div className="hidden items-center gap-1 group-hover/row:flex">
            {content.actions.map((action) => (
              <ActionButton
                key={action.id}
                size="sm"
                variant={action.emphasis === "primary" ? "primary" : "ghost"}
                onClick={fire(onEvent, action)}
              >
                {action.label}
              </ActionButton>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Compact — ActionRow header only
// ---------------------------------------------------------------------------

function CompactVariant({ loop, content, onEvent }: VariantProps) {
  const primary = content.actions.find((a) => a.emphasis === "primary");
  return (
    <ActionRow.Root tier={PRIORITY_TIER[loop.priority]}>
      <div className="bg-background-secondary relative flex flex-col gap-1 px-3 py-2 rounded-md">
        <ThreadLineWithSentence
          loop={loop}
          content={content}
          trailing={
            <>
              <IconActions content={content} onEvent={onEvent} />
              {primary && (
                <ActionButton
                  size="sm"
                  variant={
                    primary.emphasis === "primary" && content.isActionable
                      ? "primary"
                      : "secondary"
                  }
                  onClick={fire(onEvent, primary)}
                >
                  {primary.label}
                </ActionButton>
              )}
              {!primary &&
                content.actions
                  .filter((a) => a.id !== "snooze" && a.id !== "not-needed")
                  .map((action) => (
                    <ActionButton
                      key={action.id}
                      size="sm"
                      variant="secondary"
                      onClick={fire(onEvent, action)}
                    >
                      {action.label}
                    </ActionButton>
                  ))}
            </>
          }
        />
        {content.note && (
          <div className="pl-5">
            <Note content={content} />
          </div>
        )}
      </div>
    </ActionRow.Root>
  );
}

// ---------------------------------------------------------------------------
// 3. Signal — header, tree-joined sentence, footer
// ---------------------------------------------------------------------------

function SignalVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <ActionRow.Root tier={PRIORITY_TIER[loop.priority]}>
      <ActionRow.Header>
        <ThreadLineWithSentence loop={loop} content={content} />
        <ActionRow.TopActions>
          <IconActions content={content} onEvent={onEvent} />
        </ActionRow.TopActions>
      </ActionRow.Header>
      <ActionRow.Actions>
        <Note content={content} />
        <FooterButtons content={content} onEvent={onEvent} />
      </ActionRow.Actions>
    </ActionRow.Root>
  );
}

// ---------------------------------------------------------------------------
// 4. Draft — signal plus a peek at what's ready
// ---------------------------------------------------------------------------

function DraftVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <ActionRow.Root tier={PRIORITY_TIER[loop.priority]}>
      <ActionRow.Header>
        <ThreadLineWithSentence loop={loop} content={content} />
        <ActionRow.TopActions>
          <IconActions content={content} onEvent={onEvent} />
        </ActionRow.TopActions>
      </ActionRow.Header>
      {content.isActionable && loop.ready.kind === "draft" && (
        <ReplyDraftChrome>
          <p className="truncate text-sm text-foreground-secondary">
            {loop.ready.count
              ? `${loop.ready.count} drafts · `
              : `To ${loop.ready.to} · `}
            {loop.ready.preview}
          </p>
        </ReplyDraftChrome>
      )}
      {content.isActionable && loop.ready.kind === "nothing" && (
        <div className="flex items-center gap-1.5 px-3 pt-3 text-xs text-foreground-secondary">
          <CircleDashed className="size-3.5 shrink-0" />
          <span>No draft. {loop.ready.reason}.</span>
        </div>
      )}
      <ActionRow.Actions>
        <Note content={content} />
        <FooterButtons content={content} onEvent={onEvent} />
      </ActionRow.Actions>
    </ActionRow.Root>
  );
}

// ---------------------------------------------------------------------------
// 5. Loop — sentence leads, threads hang under it (unasked)
// ---------------------------------------------------------------------------

function LoopVariant({ loop, state, content, onEvent }: VariantProps) {
  const rows = loop.issue ? loop.threads.length + 1 : loop.threads.length;
  return (
    <ActionRow.Root tier={PRIORITY_TIER[loop.priority]}>
      <ActionRow.Header>
        <div className="flex flex-col">
          <div className="flex min-h-8 w-full items-center gap-2 pr-16 text-sm">
            <span
              className={
                content.isActionable
                  ? "text-foreground-primary"
                  : "text-foreground-secondary"
              }
            >
              {content.headline}{" "}
              <ActionRow.Meta>
                {formatRelativeTime(new Date(loop.waitingSince))}
              </ActionRow.Meta>
            </span>
          </div>
          {loop.threads.map((thread, index) => (
            <div key={thread.id} className={treeRowClassName}>
              <TreeJoin
                isLast={index === rows - 1}
                stretchStart={TREE_ROW_GAP_PX}
              />
              <div className={cn(treeContentClassName, "items-center")}>
                <ThreadRefInline thread={thread} />
                <StatusIndicator status={threadStatus(state)} />
              </div>
            </div>
          ))}
          {loop.issue && (
            <div className={treeRowClassName}>
              <TreeJoin isLast stretchStart={TREE_ROW_GAP_PX} />
              <div className={cn(treeContentClassName, "items-center")}>
                <span className="text-sm tabular-nums text-foreground-secondary">
                  {loop.issue.key}
                </span>
                <span className="truncate text-sm text-foreground-secondary">
                  {loop.issue.title}
                </span>
              </div>
            </div>
          )}
        </div>
        <ActionRow.TopActions>
          <IconActions content={content} onEvent={onEvent} />
        </ActionRow.TopActions>
      </ActionRow.Header>
      <ActionRow.Actions>
        <Note content={content} />
        <FooterButtons content={content} onEvent={onEvent} />
      </ActionRow.Actions>
    </ActionRow.Root>
  );
}

const VARIANT_COMPONENTS: Record<
  CollapsedVariantId,
  React.ComponentType<VariantProps>
> = {
  compact: CompactVariant,
  draft: DraftVariant,
  loop: LoopVariant,
  row: RowVariant,
  signal: SignalVariant,
};
