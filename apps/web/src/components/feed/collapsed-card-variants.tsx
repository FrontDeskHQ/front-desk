/**
 * Five layouts for the COLLAPSED feed card. Prototype: pick one, delete the rest.
 *
 * Each one is a different format, not a restyle. They share the app's design
 * tokens and primitives (surfaces, borders, type scale, Avatar, ActionButton,
 * PriorityIndicator) but no card shell. All five render the same
 * `CardContent` (card-content.ts) and send events through the same `onEvent`.
 *
 *   ledger   Two columns. Left: who's owed and for how long. Right: what to do.
 *   stepper  The loop drawn as steps (asked → fixed → told), stuck step lit.
 *   stream   Borderless activity stream, divided rows, person as the avatar.
 *   ready    The prepared work leads: the draft is the card, Send under it.
 *   tiles    A grid of tiles. Wait time is the biggest thing on each one.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import { PriorityIndicator } from "@workspace/ui/components/indicator";
import { cn } from "@workspace/ui/lib/utils";
import { AlarmClock, Check, CircleDashed, X } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { cardContent } from "./card-content";
import type { CardAction, CardContent } from "./card-content";
import type { CardEvent, CardState } from "./machine";
import type { FeedLoop, LoopKind, Priority } from "./mock-loops";

export const COLLAPSED_VARIANTS = [
  {
    hint: "Who's owed on the left, the move on the right",
    id: "ledger",
    label: "Ledger",
  },
  {
    hint: "The loop as steps, the stuck one lit",
    id: "stepper",
    label: "Stepper",
  },
  { hint: "Borderless activity stream", id: "stream", label: "Stream" },
  { hint: "The draft is the card", id: "ready", label: "Ready" },
  { hint: "Grid of tiles, wait time first", id: "tiles", label: "Tiles" },
] as const;

export type CollapsedVariantId = (typeof COLLAPSED_VARIANTS)[number]["id"];

/** How the list lays out the cards for a variant. Read by feed-list.tsx. */
export const VARIANT_STACK: Record<
  CollapsedVariantId,
  "stack" | "divided" | "grid"
> = {
  ledger: "stack",
  ready: "stack",
  stepper: "stack",
  stream: "divided",
  tiles: "grid",
};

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
        "relative h-full rounded-md outline-offset-2",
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
      <div className="pointer-events-none relative h-full [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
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

function fire(onEvent: (e: CardEvent) => void, action: CardAction) {
  return () => onEvent(action.event);
}

function primaryOf(content: CardContent): CardAction | undefined {
  return content.actions.find(
    (a) => a.id !== "snooze" && a.id !== "not-needed"
  );
}

function headlineTone(content: CardContent) {
  return content.isActionable
    ? "text-foreground-primary"
    : "text-foreground-secondary";
}

/** The main move. Primary styling only while it's actually asked of you. */
function PrimaryButton({
  content,
  onEvent,
  className,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
  className?: string;
}) {
  const action = primaryOf(content);
  if (!action) {
    return null;
  }
  return (
    <ActionButton
      size="sm"
      variant={
        action.emphasis === "primary" && content.isActionable
          ? "primary"
          : "secondary"
      }
      onClick={fire(onEvent, action)}
      className={className}
    >
      {action.label}
    </ActionButton>
  );
}

/** Snooze and Not needed as ghost icons with tooltips. */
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

/** Small bordered reference: "#1851", "ENG-377". */
function RefPill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-5 items-center rounded-sm border px-1.5 text-xs tabular-nums text-foreground-secondary">
      {children}
    </span>
  );
}

function Refs({ loop }: { loop: FeedLoop }) {
  return (
    <>
      {loop.threads.map((t) => (
        <RefPill key={t.id}>#{t.shortId}</RefPill>
      ))}
      {loop.issue && <RefPill>{loop.issue.key}</RefPill>}
    </>
  );
}

function Note({ content }: { content: CardContent }) {
  if (!content.note) {
    return null;
  }
  return (
    <span
      className={cn(
        "text-xs",
        content.note.tone === "progress"
          ? "text-foreground-primary"
          : "text-foreground-secondary"
      )}
    >
      {content.note.text}
    </span>
  );
}

function personLabel(loop: FeedLoop) {
  return loop.waitingOn.company
    ? `${loop.waitingOn.name} · ${loop.waitingOn.company}`
    : loop.waitingOn.name;
}

/** "waiting 2d", or nothing once nobody is waiting. */
function waitText(content: CardContent) {
  return content.wait ? `waiting ${content.wait}` : null;
}

// ---------------------------------------------------------------------------
// 1. Ledger: who's owed | what to do
// ---------------------------------------------------------------------------

function LedgerVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex overflow-hidden rounded-md border bg-background-tertiary">
      <div className="flex w-44 shrink-0 flex-col justify-between gap-3 border-r bg-background-secondary p-3">
        <div className="flex min-w-0 items-center gap-2">
          <Avatar variant="user" size="lg" fallback={loop.waitingOn.name} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm text-foreground-primary">
              {loop.waitingOn.name}
            </span>
            {loop.waitingOn.company && (
              <span className="truncate text-xs text-foreground-secondary">
                {loop.waitingOn.company}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-baseline gap-1.5">
          {content.wait ? (
            <>
              <span className="text-lg tabular-nums text-foreground-primary">
                {content.wait}
              </span>
              <span className="text-xs text-foreground-secondary">waiting</span>
            </>
          ) : (
            <span className="flex items-center gap-1 text-xs text-foreground-secondary">
              <Check className="size-3.5" /> Not waiting
            </span>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-3">
        <p className={cn("text-sm", headlineTone(content))}>
          {content.headline}
        </p>
        <div className="mt-auto flex items-center gap-1.5">
          <Refs loop={loop} />
          <span className="ml-2 min-w-0 truncate">
            <Note content={content} />
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <div className="flex opacity-0 transition-opacity group-hover/card:opacity-100">
              <IconActions content={content} onEvent={onEvent} />
            </div>
            <PrimaryButton content={content} onEvent={onEvent} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Stepper: the loop drawn as steps, the stuck one lit
// ---------------------------------------------------------------------------

/** Steps per loop kind, and the one a live loop is stuck on. */
const LOOP_STEPS: Record<LoopKind, { steps: string[]; stuckAt: number }> = {
  customer_waiting: { steps: ["Asked", "Answered"], stuckAt: 1 },
  escalation: {
    steps: ["Asked", "Escalated", "Engineer replied", "Customer told"],
    stuckAt: 2,
  },
  fix_shipped: { steps: ["Reported", "Fixed", "Customer told"], stuckAt: 2 },
};

function Steps({
  loop,
  state,
  content,
}: {
  loop: FeedLoop;
  state: CardState;
  content: CardContent;
}) {
  const { steps, stuckAt } = LOOP_STEPS[loop.kind];
  const closed = state.status === "handled" || state.status === "done";
  const current = closed ? steps.length : stuckAt;
  return (
    <ol className="flex min-w-0 items-center gap-2 text-xs">
      {steps.map((step, i) => {
        const done = i < current;
        const isCurrent = i === current;
        return (
          <Fragment key={step}>
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  "h-px w-5 shrink-0",
                  done || isCurrent ? "bg-foreground-tertiary" : "bg-border"
                )}
              />
            )}
            <li
              className={cn(
                "flex shrink-0 items-center gap-1.5",
                done && "text-foreground-secondary",
                isCurrent && "text-foreground-primary",
                !done && !isCurrent && "text-foreground-tertiary"
              )}
            >
              {done ? (
                <Check className="size-3.5" />
              ) : isCurrent ? (
                <span className="size-2.5 rounded-full bg-primary ring-4 ring-primary/20" />
              ) : (
                <CircleDashed className="size-3.5" />
              )}
              {step}
              {isCurrent && content.wait && (
                <span className="tabular-nums text-foreground-secondary">
                  {content.wait}
                </span>
              )}
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function StepperVariant({ loop, state, content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex flex-col gap-3 rounded-md border bg-background-tertiary p-3">
      <div className="flex items-start gap-3">
        <p className={cn("min-w-0 flex-1 text-sm", headlineTone(content))}>
          {content.headline}
        </p>
        <div className="-mt-1 -mr-1 flex shrink-0 opacity-0 transition-opacity group-hover/card:opacity-100">
          <IconActions content={content} onEvent={onEvent} />
        </div>
      </div>
      <div className="flex items-center gap-3 rounded-sm bg-background-secondary px-3 py-2">
        <Steps loop={loop} state={state} content={content} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Note content={content} />
          <PrimaryButton content={content} onEvent={onEvent} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Stream: borderless activity rows
// ---------------------------------------------------------------------------

function StreamVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex gap-3 px-1 py-4">
      <Avatar variant="user" size="xl" fallback={loop.waitingOn.name} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2 text-xs text-foreground-secondary">
          <span className="truncate tabular-nums">
            {personLabel(loop)}
            {waitText(content) && ` · ${waitText(content)}`}
          </span>
          <PriorityIndicator priority={PRIORITY_NUMBER[loop.priority]} />
        </div>
        <p className={cn("text-sm", headlineTone(content))}>
          {content.headline}
        </p>
        <div className="flex min-h-7 items-center gap-1.5 pt-1">
          <Refs loop={loop} />
          <span className="ml-2 min-w-0 truncate">
            <Note content={content} />
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <div className="flex opacity-0 transition-opacity group-hover/card:opacity-100">
              <IconActions content={content} onEvent={onEvent} />
            </div>
            <PrimaryButton content={content} onEvent={onEvent} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Ready: the prepared work is the card
// ---------------------------------------------------------------------------

function ReadyVariant({ loop, content, onEvent }: VariantProps) {
  const thread = loop.threads[0];
  const showDraft = content.isActionable || content.note?.tone === "success";
  return (
    <div className="group/card flex flex-col rounded-md border bg-background-tertiary">
      <div className="flex items-center gap-2 px-3 pt-3 text-xs text-foreground-secondary">
        <span className="truncate">
          {loop.ready.kind === "draft"
            ? `To ${loop.ready.to}`
            : `For ${loop.waitingOn.name}`}
          {thread && ` · ${thread.title}`}
        </span>
        {loop.threads.length > 1 && (
          <span className="shrink-0">+{loop.threads.length - 1}</span>
        )}
        {content.wait && (
          <span className="ml-auto shrink-0 tabular-nums">{content.wait}</span>
        )}
      </div>
      <div className="px-3 pt-2 pb-3">
        {showDraft && loop.ready.kind === "draft" ? (
          <blockquote className="line-clamp-2 border-l-2 border-border-secondary pl-3 text-sm text-foreground-primary">
            {loop.ready.preview}
          </blockquote>
        ) : (
          <p className={cn("text-sm", headlineTone(content))}>
            {content.headline}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2 border-t px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-xs text-foreground-secondary">
          {content.note
            ? content.note.text
            : showDraft && loop.ready.kind === "draft"
              ? content.headline
              : loop.ready.kind === "nothing" && content.isActionable
                ? `Nothing drafted. ${loop.ready.reason}.`
                : null}
        </span>
        <div className="flex shrink-0 opacity-0 transition-opacity group-hover/card:opacity-100">
          <IconActions content={content} onEvent={onEvent} />
        </div>
        <PrimaryButton content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Tiles: grid, wait time first
// ---------------------------------------------------------------------------

function TilesVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex h-full flex-col gap-3 rounded-md border bg-background-tertiary p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-2xl tabular-nums text-foreground-primary">
            {content.wait ?? (
              <Check className="my-1 size-6 text-foreground-secondary" />
            )}
          </span>
          <span className="truncate text-xs text-foreground-secondary">
            {content.wait
              ? `${loop.waitingOn.name} waiting`
              : personLabel(loop)}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <div className="flex opacity-0 transition-opacity group-hover/card:opacity-100">
            <IconActions content={content} onEvent={onEvent} />
          </div>
          <PriorityIndicator priority={PRIORITY_NUMBER[loop.priority]} />
        </div>
      </div>
      <p className={cn("line-clamp-3 text-sm", headlineTone(content))}>
        {content.headline}
      </p>
      <div className="mt-auto flex flex-col gap-2">
        <Note content={content} />
        <PrimaryButton
          content={content}
          onEvent={onEvent}
          className="w-full justify-center"
        />
      </div>
    </div>
  );
}

const VARIANT_COMPONENTS: Record<
  CollapsedVariantId,
  React.ComponentType<VariantProps>
> = {
  ledger: LedgerVariant,
  ready: ReadyVariant,
  stepper: StepperVariant,
  stream: StreamVariant,
  tiles: TilesVariant,
};
