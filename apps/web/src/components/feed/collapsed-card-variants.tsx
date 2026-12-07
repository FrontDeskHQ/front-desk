/**
 * Layouts for the COLLAPSED feed card. Prototype: pick one, delete the rest.
 *
 * WHAT a card shows per status is fixed in card-content.ts (`DISCLOSURE`).
 * These variants only decide HOW. They share two things:
 *
 * - `QuietRow`: every status that isn't asking you for anything
 *   (agent_working, snoozed, handled, done) renders as one quiet line:
 *   subject + what's happening or how it ended. Same in every variant, so the
 *   comparison is about the card that asks for a decision.
 * - `SubjectMark`: the card's face. One customer → their avatar. Several
 *   threads → a stack icon. A PR → the PR icon. A single avatar never stands
 *   in for a group.
 *
 * The five "needs you" layouts:
 *   ask     What matters now leads, context under it.
 *   story   Context then ask as one paragraph, subject in a footer line.
 *   inbox   Dense two-line rows. Drops context to test if it's needed.
 *   latest  The last two history entries stand in for prose context.
 *   draft   What the Agent prepared is shown, not described.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { AlarmClock, GitPullRequest, Layers, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { cardContent, formatWait } from "./card-content";
import type { CardAction, CardContent, SubjectView } from "./card-content";
import type { CardEvent, CardState, CardStatus } from "./machine";
import type { FeedLoop } from "./mock-loops";

export const COLLAPSED_VARIANTS = [
  { hint: "What matters now leads, context under it", id: "ask", label: "Ask" },
  { hint: "Context then ask as one paragraph", id: "story", label: "Story" },
  { hint: "Dense rows, no context", id: "inbox", label: "Inbox" },
  {
    hint: "Last two history entries instead of context",
    id: "latest",
    label: "Latest",
  },
  { hint: "Shows the prepared draft", id: "draft", label: "Draft" },
] as const;

export type CollapsedVariantId = (typeof COLLAPSED_VARIANTS)[number]["id"];

/** How the list lays out "needs you" cards for a variant. Read by feed-list.tsx. */
export const VARIANT_STACK: Record<CollapsedVariantId, "stack" | "divided"> = {
  ask: "stack",
  draft: "stack",
  inbox: "divided",
  latest: "stack",
  story: "stack",
};

/** Statuses that never ask for a decision render as a `QuietRow`. */
export const QUIET_STATUSES: ReadonlySet<CardStatus> = new Set([
  "agent_working",
  "snoozed",
  "handled",
  "done",
]);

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
  const Variant = QUIET_STATUSES.has(props.state.status)
    ? QuietRow
    : VARIANT_COMPONENTS[variant];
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

/** One customer → avatar. Several threads → stack icon. PR → PR icon. */
function SubjectMark({
  subject,
  size = "lg",
}: {
  subject: SubjectView;
  size?: "md" | "lg";
}) {
  const [person] = subject.people;
  if (subject.kind === "thread" && person) {
    return <Avatar variant="user" size={size} fallback={person.name} />;
  }
  const Icon = subject.kind === "pr" ? GitPullRequest : Layers;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-sm border bg-background-secondary text-foreground-secondary",
        size === "lg" ? "size-6" : "size-4"
      )}
    >
      <Icon className={size === "lg" ? "size-3.5" : "size-2.5"} />
    </span>
  );
}

/** Title + who, stacked. The subject's identity line. */
function SubjectHeader({
  subject,
  trailing,
}: {
  subject: SubjectView;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <SubjectMark subject={subject} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground-primary">
          {subject.title}{" "}
          <span className="tabular-nums text-foreground-secondary">
            {subject.ref}
          </span>
        </span>
        <span className="truncate text-xs text-foreground-secondary">
          {subject.who}
        </span>
      </div>
      {trailing}
    </div>
  );
}

function Wait({ content }: { content: CardContent }) {
  if (!content.wait) {
    return null;
  }
  return (
    <span className="shrink-0 text-xs tabular-nums text-foreground-secondary">
      waiting {content.wait}
    </span>
  );
}

function fire(onEvent: (e: CardEvent) => void, action: CardAction) {
  return () => onEvent(action.event);
}

function isIconAction(action: CardAction) {
  return action.id === "snooze" || action.id === "not-needed";
}

/** Snooze + Not needed (icons, on hover), then the main move. */
function Actions({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  const snooze = content.actions.find((a) => a.id === "snooze");
  const notNeeded = content.actions.find((a) => a.id === "not-needed");
  const main = content.actions.filter((a) => !isIconAction(a));
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <div className="flex opacity-0 transition-opacity group-hover/card:opacity-100">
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
      </div>
      {main.map((action) => (
        <ActionButton
          key={action.id}
          size="sm"
          variant={
            content.tone === "ask" && action.emphasis === "primary"
              ? "primary"
              : "secondary"
          }
          onClick={fire(onEvent, action)}
        >
          {action.label}
        </ActionButton>
      ))}
    </div>
  );
}

function NowLine({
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
        content.tone === "receipt"
          ? "text-foreground-secondary"
          : "text-foreground-primary",
        className
      )}
    >
      {content.now}
    </p>
  );
}

const CARD =
  "group/card flex flex-col rounded-md border bg-background-tertiary";

// ---------------------------------------------------------------------------
// Quiet row — every status that isn't asking for a decision
// ---------------------------------------------------------------------------

function QuietRow({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex min-h-10 items-center gap-2 px-1 py-1.5 text-sm">
      <SubjectMark subject={content.subject} size="md" />
      <span className="max-w-[40%] shrink-0 truncate text-foreground-primary">
        {content.subject.title}
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground-secondary">
        {content.now}
      </span>
      <Wait content={content} />
      <div className="opacity-0 transition-opacity group-hover/card:opacity-100">
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Ask — what matters now leads, context under it
// ---------------------------------------------------------------------------

function AskVariant({ content, onEvent }: VariantProps) {
  return (
    <div className={cn(CARD, "gap-3 p-3")}>
      <SubjectHeader
        subject={content.subject}
        trailing={<Wait content={content} />}
      />
      <div className="flex flex-col gap-1">
        <NowLine content={content} />
        {content.context && (
          <p className="text-sm text-foreground-secondary">{content.context}</p>
        )}
      </div>
      <div className="flex justify-end">
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Story — context and ask as one paragraph, subject in the footer
// ---------------------------------------------------------------------------

function StoryVariant({ content, onEvent }: VariantProps) {
  return (
    <div className={CARD}>
      <p className="p-3 text-sm">
        {content.context && (
          <span className="text-foreground-secondary">{content.context} </span>
        )}
        <span
          className={
            content.tone === "receipt"
              ? "text-foreground-secondary"
              : "text-foreground-primary"
          }
        >
          {content.now}
        </span>
      </p>
      <div className="flex items-center gap-2 border-t px-3 py-2">
        <SubjectMark subject={content.subject} size="md" />
        <span className="min-w-0 truncate text-xs text-foreground-secondary">
          {content.subject.title} · {content.subject.who}
        </span>
        {content.refs && (
          <span className="shrink-0 text-xs tabular-nums text-foreground-tertiary">
            {content.refs.join(" ")}
          </span>
        )}
        <span className="ml-auto" />
        <Wait content={content} />
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Inbox — dense rows, no context
// ---------------------------------------------------------------------------

function InboxVariant({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex items-center gap-3 px-1 py-3">
      <SubjectMark subject={content.subject} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-foreground-primary">
          {content.subject.title}
          <span className="text-foreground-secondary">
            {" "}
            · {content.subject.who}
          </span>
        </span>
        <span className="truncate text-sm text-foreground-secondary">
          {content.now}
        </span>
      </div>
      <Wait content={content} />
      <Actions content={content} onEvent={onEvent} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Latest — the last history entries instead of prose context
// ---------------------------------------------------------------------------

function LatestVariant({ content, onEvent }: VariantProps) {
  return (
    <div className={cn(CARD, "gap-3 p-3")}>
      <SubjectHeader
        subject={content.subject}
        trailing={<Wait content={content} />}
      />
      {content.latest && (
        <ol className="flex flex-col gap-1 border-l pl-3 ml-3">
          {content.latest.map((entry) => (
            <li
              key={`${entry.at}-${entry.text}`}
              className="flex min-w-0 items-baseline gap-2 text-xs"
            >
              <span className="w-8 shrink-0 tabular-nums text-foreground-tertiary">
                {formatWait(entry.at)}
              </span>
              <span className="truncate text-foreground-secondary">
                <span className="text-foreground-primary">{entry.actor}</span>{" "}
                {entry.text}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex items-center gap-3">
        <NowLine content={content} className="min-w-0 flex-1" />
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Draft — show what the Agent prepared
// ---------------------------------------------------------------------------

function DraftVariant({ content, onEvent }: VariantProps) {
  const { ready } = content;
  return (
    <div className={cn(CARD, "gap-3 p-3")}>
      <SubjectHeader
        subject={content.subject}
        trailing={<Wait content={content} />}
      />
      <NowLine content={content} />
      {ready?.kind === "draft" && (
        <div className="flex flex-col gap-1 rounded-sm bg-background-secondary px-3 py-2">
          <span className="text-xs text-foreground-secondary">
            {ready.count ? `${ready.count} drafts · ` : ""}To {ready.to}
          </span>
          <p className="line-clamp-2 text-sm text-foreground-secondary">
            {ready.preview}
          </p>
        </div>
      )}
      {ready?.kind === "nothing" && (
        <div className="rounded-sm border border-dashed px-3 py-2 text-xs text-foreground-secondary">
          Nothing drafted. {ready.reason}.
        </div>
      )}
      <div className="flex justify-end">
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

const VARIANT_COMPONENTS: Record<
  CollapsedVariantId,
  React.ComponentType<VariantProps>
> = {
  ask: AskVariant,
  draft: DraftVariant,
  inbox: InboxVariant,
  latest: LatestVariant,
  story: StoryVariant,
};
