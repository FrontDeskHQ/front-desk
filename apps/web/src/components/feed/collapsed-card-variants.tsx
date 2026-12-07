/**
 * Layouts for the COLLAPSED feed card. Prototype: pick one, delete the rest.
 *
 * WHAT a card shows per status is fixed in card-content.ts (`DISCLOSURE`).
 * These variants only decide HOW. They share two things:
 *
 * - `QuietRow`: every status that isn't asking you for anything
 *   (agent_working, snoozed, handled, done) renders as one quiet line.
 * - `SubjectMark`: the card's face. One customer → their avatar. Several
 *   threads → a stack icon. A PR → the PR icon. A single avatar never stands
 *   in for a group.
 *
 * Batch 4: all five build on "Story" (what happened + the ask as one
 * paragraph). The density ceiling is the old "Ask" card: no variant is
 * taller than that. Three are cardless.
 *
 *   story   Bordered card: paragraph, then a footer line with the subject.
 *   open    Cardless Story: same anatomy, rows split by dividers.
 *   byline  Cardless: subject as a byline above the paragraph.
 *   gutter  Cardless: subject mark in a left gutter, no dividers, just space.
 *   inline  Cardless: the main action ends the paragraph as a link.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import {
  AlarmClock,
  ArrowRight,
  GitPullRequest,
  Layers,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { cardContent } from "./card-content";
import type { CardAction, CardContent, SubjectView } from "./card-content";
import type { CardEvent, CardState, CardStatus } from "./machine";
import type { FeedLoop } from "./mock-loops";

export const COLLAPSED_VARIANTS = [
  { hint: "Bordered card, subject in the footer", id: "story", label: "Story" },
  { hint: "Cardless, divided rows", id: "open", label: "Open" },
  {
    hint: "Cardless, subject as a byline on top",
    id: "byline",
    label: "Byline",
  },
  {
    hint: "Cardless, mark in a gutter, no dividers",
    id: "gutter",
    label: "Gutter",
  },
  {
    hint: "Cardless, action ends the paragraph",
    id: "inline",
    label: "Inline",
  },
] as const;

export type CollapsedVariantId = (typeof COLLAPSED_VARIANTS)[number]["id"];

export type Arrangement = "stack" | "divided" | "spaced";

/** How the list lays out "needs you" cards for a variant. Read by feed-list.tsx. */
export const VARIANT_STACK: Record<CollapsedVariantId, Arrangement> = {
  byline: "divided",
  gutter: "spaced",
  inline: "divided",
  open: "divided",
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
  size = "md",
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

/** "SSO login fails · Priya Nair · Lumen Health · #1851". One muted line. */
function SubjectLine({
  content,
  withMark = true,
  className,
}: {
  content: CardContent;
  withMark?: boolean;
  className?: string;
}) {
  const { subject, links } = content;
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-xs text-foreground-secondary",
        className
      )}
    >
      {withMark && <SubjectMark subject={subject} />}
      <span className="truncate">
        <span className="text-foreground-primary">{subject.title}</span>
        {" · "}
        {subject.who}
        {links && links.length > 0 && (
          <span className="text-foreground-tertiary">
            {" "}
            · {links.join(" · ")}
          </span>
        )}
      </span>
    </div>
  );
}

/** Only rendered past the reply goal. Otherwise wait time is noise. */
function Overdue({ content }: { content: CardContent }) {
  if (!content.overdue) {
    return null;
  }
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-foreground-primary">
      <span className="size-1.5 rounded-full bg-destructive" />
      Waiting {content.overdue.waited} · goal {content.overdue.goal}
    </span>
  );
}

/** What happened (muted) + what matters now (primary), as one paragraph. */
function Story({
  content,
  className,
  children,
}: {
  content: CardContent;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <p className={cn("text-sm", className)}>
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
      {children}
    </p>
  );
}

function fire(onEvent: (e: CardEvent) => void, action: CardAction) {
  return () => onEvent(action.event);
}

function isIconAction(action: CardAction) {
  return action.id === "snooze" || action.id === "not-needed";
}

function mainActions(content: CardContent) {
  return content.actions.filter((a) => !isIconAction(a));
}

/** Snooze + Not needed as ghost icons, revealed on hover. */
function HoverIcons({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  const snooze = content.actions.find((a) => a.id === "snooze");
  const notNeeded = content.actions.find((a) => a.id === "not-needed");
  return (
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
  );
}

/** Hover icons, then the main move as a button. */
function Actions({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <HoverIcons content={content} onEvent={onEvent} />
      {mainActions(content).map((action) => (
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

// ---------------------------------------------------------------------------
// Quiet row — every status that isn't asking for a decision
// ---------------------------------------------------------------------------

function QuietRow({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex min-h-10 items-center gap-2 px-1 py-1.5 text-sm">
      <SubjectMark subject={content.subject} />
      <span className="max-w-[40%] shrink-0 truncate text-foreground-primary">
        {content.subject.title}
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground-secondary">
        {content.now}
      </span>
      <Overdue content={content} />
      <div className="opacity-0 transition-opacity group-hover/card:opacity-100">
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Story — bordered card, subject in the footer
// ---------------------------------------------------------------------------

function StoryVariant({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex flex-col rounded-md border bg-background-tertiary">
      <Story content={content} className="p-3" />
      <div className="flex items-center gap-3 border-t px-3 py-2">
        <SubjectLine content={content} className="flex-1" />
        <Overdue content={content} />
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Open — cardless Story
// ---------------------------------------------------------------------------

function OpenVariant({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex flex-col gap-2 px-1 py-4">
      <Story content={content} />
      <div className="flex items-center gap-3">
        <SubjectLine content={content} className="flex-1" />
        <Overdue content={content} />
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Byline — subject on top, paragraph and action below
// ---------------------------------------------------------------------------

function BylineVariant({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex flex-col gap-1.5 px-1 py-4">
      <div className="flex items-center gap-3">
        <SubjectLine content={content} className="flex-1" />
        <Overdue content={content} />
      </div>
      <div className="flex items-end gap-6">
        <Story content={content} className="flex-1" />
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Gutter — mark in a left gutter, separated by space only
// ---------------------------------------------------------------------------

function GutterVariant({ content, onEvent }: VariantProps) {
  return (
    <div className="group/card flex gap-3 px-1">
      <div className="pt-0.5">
        <SubjectMark subject={content.subject} size="lg" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <SubjectLine content={content} withMark={false} />
        <Story content={content} />
        <div className="flex min-h-6 items-center justify-end gap-3">
          <Overdue content={content} />
          <span className="flex-1" />
          <Actions content={content} onEvent={onEvent} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Inline — the main action closes the paragraph
// ---------------------------------------------------------------------------

function InlineVariant({ content, onEvent }: VariantProps) {
  const main = mainActions(content);
  return (
    <div className="group/card flex flex-col gap-2 px-1 py-4">
      <Story content={content}>
        {main.map((action) => (
          <button
            key={action.id}
            type="button"
            onClick={fire(onEvent, action)}
            className="ml-2 inline-flex items-center gap-1 whitespace-nowrap text-brand hover:underline underline-offset-4"
          >
            {action.label}
            <ArrowRight className="size-3.5" />
          </button>
        ))}
      </Story>
      <div className="flex items-center gap-3">
        <SubjectLine content={content} className="flex-1" />
        <Overdue content={content} />
        <HoverIcons content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

const VARIANT_COMPONENTS: Record<
  CollapsedVariantId,
  React.ComponentType<VariantProps>
> = {
  byline: BylineVariant,
  gutter: GutterVariant,
  inline: InlineVariant,
  open: OpenVariant,
  story: StoryVariant,
};
