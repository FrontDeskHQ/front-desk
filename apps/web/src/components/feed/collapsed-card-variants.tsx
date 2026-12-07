/**
 * Five layouts for the COLLAPSED feed card. Prototype: pick one, delete the rest.
 *
 * All five render the same `CardContent` (card-content.ts) and send events
 * through the same `onEvent`, so they differ only in what they put first.
 *
 *   line    One row. Priority, sentence, wait, one button. Densest.
 *   who     Who's waiting leads (avatars, name, company, wait), sentence below.
 *   ready   Sentence, then a peek at what the Agent prepared (the draft).
 *   clock   Wait time is the big left column; urgency by how long.
 *   verb    (unasked) The primary action is the title; the sentence explains it.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import {
  ArrowUpRight,
  CornerDownLeft,
  MessageCircle,
  PackageCheck,
} from "lucide-react";
import { useEffect, useState } from "react";

import { cardContent, KIND_LABEL } from "./card-content";
import type { CardAction, CardContent } from "./card-content";
import type { CardEvent, CardState } from "./machine";
import type { FeedLoop, LoopKind, Priority } from "./mock-loops";

export const COLLAPSED_VARIANTS = [
  { id: "line", label: "Line", hint: "One row, densest" },
  { id: "who", label: "Who's waiting", hint: "Person leads" },
  { id: "ready", label: "What's ready", hint: "Draft peek" },
  { id: "clock", label: "Clock", hint: "Wait time leads" },
  { id: "verb", label: "Verb first", hint: "Unasked: action is the title" },
] as const;

export type CollapsedVariantId = (typeof COLLAPSED_VARIANTS)[number]["id"];

export interface FeedCardProps {
  loop: FeedLoop;
  state: CardState;
  onEvent: (event: CardEvent) => void;
  selected: boolean;
  onSelect: () => void;
}

export function FeedCard({
  variant,
  ...props
}: FeedCardProps & { variant: CollapsedVariantId }) {
  const content = useCardContent(props.loop, props.state);
  const Variant = VARIANT_COMPONENTS[variant];
  return (
    <CardShell {...props} isActionable={content.isActionable}>
      <Variant {...props} content={content} />
      {props.state.view === "expanded" && (
        <div className="mt-3 rounded-md border border-dashed px-3 py-6 text-center text-xs text-foreground-tertiary">
          Expanded view isn't designed yet. Send COLLAPSE from the controls.
        </div>
      )}
    </CardShell>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

type VariantProps = FeedCardProps & { content: CardContent };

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

function CardShell({
  selected,
  onSelect,
  isActionable,
  children,
}: Pick<FeedCardProps, "selected" | "onSelect"> & {
  isActionable: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "group/card relative rounded-lg border bg-background-primary px-3 py-2.5 text-left transition-colors",
        "hover:bg-background-secondary has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-ring/50",
        !isActionable && "bg-transparent",
        selected && "ring-2 ring-brand/60"
      )}
    >
      {/* Whole-card hit area that selects the card for the dev controls. The
          content sits above it and only its own buttons take clicks. */}
      <button
        type="button"
        aria-label="Select card"
        onClick={onSelect}
        className="absolute inset-0 rounded-lg outline-none"
      />
      <div className="pointer-events-none relative [&_button]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
}

const KIND_ICON: Record<
  LoopKind,
  React.ComponentType<{ className?: string }>
> = {
  customer_waiting: MessageCircle,
  escalation: ArrowUpRight,
  fix_shipped: PackageCheck,
};

function KindIcon({ kind, className }: { kind: LoopKind; className?: string }) {
  const Icon = KIND_ICON[kind];
  return (
    <Icon className={cn("size-3.5 text-foreground-tertiary", className)} />
  );
}

const PRIORITY_CLASS: Record<Priority, string> = {
  high: "bg-orange-500",
  low: "border border-foreground-tertiary bg-transparent",
  medium: "bg-foreground-tertiary",
  urgent: "bg-red-500",
};

function PriorityDot({ priority }: { priority: Priority }) {
  return (
    <span
      title={`Priority: ${priority}`}
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        PRIORITY_CLASS[priority]
      )}
    />
  );
}

function Note({
  content,
  className,
}: {
  content: CardContent;
  className?: string;
}) {
  if (!content.note) {
    return null;
  }
  return (
    <span
      className={cn(
        "text-xs",
        content.note.tone === "progress" && "text-brand",
        content.note.tone === "success" &&
          "text-emerald-600 dark:text-emerald-500",
        content.note.tone === "muted" && "text-foreground-tertiary",
        className
      )}
    >
      {content.note.text}
    </span>
  );
}

function Actions({
  actions,
  onEvent,
  className,
}: {
  actions: CardAction[];
  onEvent: (e: CardEvent) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex shrink-0 items-center gap-1", className)}>
      {actions.map((action) => (
        <Button
          key={action.id}
          size="sm"
          variant={action.emphasis === "primary" ? "primary" : "ghost"}
          className={cn(
            action.emphasis === "quiet" &&
              "text-foreground-secondary opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100"
          )}
          onClick={(e) => {
            e.stopPropagation();
            onEvent(action.event);
          }}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}

function Headline({
  content,
  className,
}: {
  content: CardContent;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "text-sm",
        content.isActionable
          ? "text-foreground-primary"
          : "text-foreground-secondary",
        className
      )}
    >
      {content.headline}
    </p>
  );
}

// ---------------------------------------------------------------------------
// 1. Line — one row
// ---------------------------------------------------------------------------

function LineVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <div className="flex items-center gap-2.5">
      <PriorityDot priority={loop.priority} />
      <KindIcon kind={loop.kind} />
      <div className="min-w-0 flex-1">
        <Headline content={content} className="truncate" />
        {content.note && <Note content={content} className="block truncate" />}
      </div>
      {content.wait && (
        <span className="shrink-0 text-xs tabular-nums text-foreground-tertiary">
          {content.wait}
        </span>
      )}
      <Actions actions={content.actions} onEvent={onEvent} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Who's waiting — person leads
// ---------------------------------------------------------------------------

function WhoVariant({ loop, content, onEvent }: VariantProps) {
  const customers = loop.threads.map((t) => t.customer);
  const first = customers[0] ?? loop.waitingOn;
  const others = customers.length - 1;
  return (
    <div className="flex items-start gap-3">
      <div className="flex shrink-0 -space-x-1.5 pt-0.5">
        {customers.slice(0, 3).map((c) => (
          <Avatar
            key={c.name}
            size="lg"
            variant="user"
            fallback={c.name}
            className="ring-2 ring-background-primary"
          />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs text-foreground-secondary">
          <span className="font-medium text-foreground-primary">
            {others > 0 ? `${first.company} +${others}` : first.name}
          </span>
          {others === 0 && first.company && <span>· {first.company}</span>}
          {content.wait && <span>· waiting {content.wait}</span>}
          <PriorityDot priority={loop.priority} />
        </div>
        <Headline content={content} className="mt-0.5" />
        <Note content={content} className="mt-0.5 block" />
      </div>
      <Actions
        actions={content.actions}
        onEvent={onEvent}
        className="self-center"
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. What's ready — draft peek
// ---------------------------------------------------------------------------

function ReadyVariant({ loop, content, onEvent }: VariantProps) {
  const showReady = content.isActionable;
  return (
    <div className="flex items-start gap-3">
      <div className="flex shrink-0 items-center gap-1.5 pt-1">
        <PriorityDot priority={loop.priority} />
      </div>
      <div className="min-w-0 flex-1">
        <Headline content={content} />
        {showReady && loop.ready.kind === "draft" && (
          <div className="mt-1.5 flex min-w-0 items-start gap-1.5 border-l-2 border-brand/40 pl-2 text-xs text-foreground-secondary">
            <span className="shrink-0 font-medium">
              {loop.ready.count
                ? `${loop.ready.count} drafts`
                : `To ${loop.ready.to}`}
            </span>
            <span className="truncate italic">“{loop.ready.preview}”</span>
          </div>
        )}
        {showReady && loop.ready.kind === "nothing" && (
          <div className="mt-1.5 border-l-2 border-amber-500/50 pl-2 text-xs text-foreground-secondary">
            Nothing drafted: {loop.ready.reason}
          </div>
        )}
        <Note content={content} className="mt-1 block" />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {content.wait && (
          <span className="text-xs tabular-nums text-foreground-tertiary">
            {content.wait}
          </span>
        )}
        <Actions actions={content.actions} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Clock — wait time leads
// ---------------------------------------------------------------------------

function clockTone(since: number): string {
  const hours = (Date.now() - since) / 3_600_000;
  if (hours >= 24) {
    return "text-red-600 dark:text-red-400";
  }
  if (hours >= 2) {
    return "text-amber-600 dark:text-amber-500";
  }
  return "text-foreground-primary";
}

function ClockVariant({ loop, content, onEvent }: VariantProps) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex w-12 shrink-0 flex-col items-center border-r pr-3">
        <span
          className={cn(
            "text-lg font-semibold tabular-nums leading-tight",
            content.isActionable
              ? clockTone(loop.waitingSince)
              : "text-foreground-tertiary"
          )}
        >
          {content.wait ?? "—"}
        </span>
        <span className="text-[10px] uppercase tracking-wide text-foreground-tertiary">
          {content.wait ? "waiting" : "closed"}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs text-foreground-tertiary">
          <PriorityDot priority={loop.priority} />
          <KindIcon kind={loop.kind} className="size-3" />
          <span>{KIND_LABEL[loop.kind]}</span>
          <span>· {loop.waitingOn.company ?? loop.waitingOn.name}</span>
        </div>
        <Headline content={content} className="mt-0.5" />
        <Note content={content} className="mt-0.5 block" />
      </div>
      <Actions actions={content.actions} onEvent={onEvent} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Verb first — the primary action is the title (unasked variant)
// ---------------------------------------------------------------------------

function VerbVariant({ loop, state, content, onEvent }: VariantProps) {
  const primary = content.actions.find((a) => a.emphasis === "primary");
  const quiet = content.actions.filter((a) => a.emphasis === "quiet");
  const verbLeads = state.status === "needs_you" && primary !== undefined;
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        {verbLeads && primary ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEvent(primary.event);
            }}
            className="group/verb inline-flex items-center gap-1.5 text-[15px] font-semibold text-foreground-primary hover:text-brand"
          >
            <PriorityDot priority={loop.priority} />
            {primary.label}
            <CornerDownLeft className="size-3.5 text-foreground-tertiary group-hover/verb:text-brand" />
          </button>
        ) : (
          <div className="flex items-center gap-1.5 text-sm font-medium text-foreground-secondary">
            <KindIcon kind={loop.kind} />
            {KIND_LABEL[loop.kind]}
          </div>
        )}
        <Headline
          content={content}
          className="mt-0.5 text-foreground-secondary"
        />
        <Note content={content} className="mt-0.5 block" />
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {content.wait && (
          <span className="text-xs tabular-nums text-foreground-tertiary">
            {content.wait}
          </span>
        )}
        <Actions
          actions={verbLeads ? quiet : content.actions}
          onEvent={onEvent}
        />
      </div>
    </div>
  );
}

const VARIANT_COMPONENTS: Record<
  CollapsedVariantId,
  React.ComponentType<VariantProps>
> = {
  clock: ClockVariant,
  line: LineVariant,
  ready: ReadyVariant,
  verb: VerbVariant,
  who: WhoVariant,
};
