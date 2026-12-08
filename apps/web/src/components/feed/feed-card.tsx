/**
 * The COLLAPSED feed card. Locked layout: "Open" (picked 2026-12-07 after
 * four rounds; the rejected variants live in git history on this branch).
 *
 * WHAT a card shows per status is fixed in card-content.ts (`DISCLOSURE`).
 * This file only decides HOW, with two shapes:
 *
 * - `NeedsYouRow` (needs_you, sending): cardless. One paragraph, muted
 *   "what happened" then the ask, and a footer line with the subject and
 *   the actions. Rows are
 *   separated by dividers in feed-list.tsx; no border or background.
 * - `QuietRow` (agent_working, snoozed, handled, done): one line, subject +
 *   what's happening or how it ended. Actions show on hover.
 *
 * Clicking a row expands it into a card (`CardFrame` + a taller body); one
 * card is expanded at a time (use-feed.ts). Clicking the expanded card's
 * row, or Escape, collapses it. The expanded content isn't designed yet.
 *
 * `SubjectMark` is the face: one customer → their avatar. A group of threads
 * or a PR gets no mark at all; a single avatar never stands in for a group.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import { SurfaceFrame } from "@workspace/ui/components/surface-frame";
import { cn } from "@workspace/ui/lib/utils";
import { AlarmClock, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

import { cardContent } from "./card-content";
import type { CardAction, CardContent, SubjectView } from "./card-content";
import type { CardEvent, CardState, CardStatus } from "./machine";
import type { FeedLoop } from "./mock-loops";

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

type RowProps = FeedCardProps & { content: CardContent };

export function FeedCard(props: FeedCardProps) {
  const { state, onEvent, onSelect } = props;
  const content = useCardContent(props.loop, state);
  const Row = QUIET_STATUSES.has(state.status) ? QuietRow : NeedsYouRow;
  const expanded = state.view === "expanded";
  const reduce = useReducedMotion();
  const motionT = reduce ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT_CUBIC };

  useEffect(() => {
    if (!expanded) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onEvent({ type: "COLLAPSE" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, onEvent]);

  return (
    <motion.div
      initial={false}
      animate={{ marginBottom: expanded ? 8 : 0, marginTop: expanded ? 8 : 0 }}
      transition={motionT}
      className={cn(
        "group/row relative rounded-lg outline-offset-4",
        props.selected &&
          "outline outline-1 outline-dashed outline-foreground-tertiary"
      )}
    >
      <CardFrame expanded={expanded} />
      <div className="relative">
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse card" : "Expand card"}
          onClick={() => {
            onSelect();
            onEvent({ type: expanded ? "COLLAPSE" : "EXPAND" });
          }}
          className="absolute inset-y-0 -inset-x-3 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          <Row {...props} content={content} />
        </div>
      </div>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={motionT}
            className="relative overflow-hidden"
          >
            <div className="flex min-h-56 items-center justify-center px-1 pb-4 text-xs text-foreground-tertiary">
              Expanded content isn't designed yet
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

const EASE_OUT_CUBIC = [0.215, 0.61, 0.355, 1] as const;

/**
 * What turns a cardless row into a card. Collapsed, it's only a faint hover
 * tint so the row reads as clickable. Expanded, it's a full surface frame:
 * border, fill and elevation. It sits 12px outside the row (`-inset-x-3`)
 * so the row's text doesn't move when the frame appears.
 */
function CardFrame({ expanded }: { expanded: boolean }) {
  return (
    <>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 -inset-x-3 rounded-lg bg-foreground-primary/[0.03] opacity-0 transition-opacity duration-150",
          !expanded && "group-hover/row:opacity-100"
        )}
      />
      <SurfaceFrame
        aria-hidden
        radius="lg"
        elevation="sm"
        className={cn(
          "pointer-events-none absolute! inset-y-0 -inset-x-3 before:bg-background-primary transition-opacity duration-200",
          expanded ? "opacity-100" : "opacity-0"
        )}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Needs you (and sending)
// ---------------------------------------------------------------------------

function NeedsYouRow({ content, onEvent }: RowProps) {
  return (
    <div className="group/card flex flex-col gap-2 px-1 py-4">
      <Story content={content} />
      <div className="flex items-center gap-3">
        <SubjectLine content={content} className="flex-1" />
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Quiet row — every status that isn't asking for a decision
// ---------------------------------------------------------------------------

function QuietRow({ content, onEvent }: RowProps) {
  return (
    <div className="group/card flex min-h-10 items-center gap-2 px-1 py-1.5 text-sm">
      <SubjectMark subject={content.subject} />
      <span className="max-w-[40%] shrink-0 truncate text-foreground-primary">
        {content.subject.title}
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground-secondary">
        {content.now}
      </span>
      <div className="opacity-0 transition-opacity group-hover/card:opacity-100">
        <Actions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pieces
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

/** One customer → avatar. A group or PR → nothing. */
function SubjectMark({ subject }: { subject: SubjectView }) {
  const [person] = subject.people;
  if (subject.kind === "thread" && person) {
    return <Avatar variant="user" size="md" fallback={person.name} />;
  }
  return null;
}

/**
 * The footer facts as pills: title, then (avatar) person, then company. Every
 * pill is primary text; nothing muted. Several companies → `PillStack`.
 */
function SubjectLine({
  content,
  className,
}: {
  content: CardContent;
  className?: string;
}) {
  const { subject } = content;
  const [person] = subject.people;
  const single = subject.kind === "thread" && person;
  return (
    <div className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <span className={cn(PILL, "min-w-0 shrink")}>
        <span className="truncate">{subject.title}</span>
      </span>
      {single ? (
        <>
          <span className={cn(PILL, "pl-[3px]")}>
            <Avatar variant="user" size="sm" fallback={person.name} />
            {person.name}
          </span>
          {person.company && (
            <span className={cn(PILL, "pl-[3px]")}>
              <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={person.company} />
              {person.company}
            </span>
          )}
        </>
      ) : (
        <PillStack items={subject.companies} />
      )}
    </div>
  );
}

/**
 * `rounded-sm` is 6px in this theme, which turns a 12px org avatar into a
 * circle. 3px keeps it a rounded square at pill size. The fallback (the
 * colored initial) carries its own `rounded-sm` and Avatar doesn't take a
 * class for it, so the radius is set on the children too. `mr-[0.5px]`: a square
 * reads closer to its text than a circle does, so it gets 0.5px more room.
 */
const ORG_AVATAR = "mr-[0.5px] rounded-[3px] *:rounded-[3px]";

const PILL =
  "flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border bg-background-tertiary px-2 text-xs text-foreground-primary";

/**
 * The shadow the pill in front casts on this one. A transparent pill-shaped
 * ghost sits exactly where the front pill's right end overlaps (10px in, as
 * `-ml-2.5`), and only its shadow shows. The pill's `overflow-hidden` clips
 * it, so the shadow lands on this pill and nowhere else. Gone on hover, when
 * the stack fans out.
 */
const STACK_SHADOW =
  "before:-inset-y-px before:pointer-events-none before:absolute before:right-[calc(100%-10px)] before:w-5 before:rounded-full before:shadow-[1px_0_4px_rgb(0_0_0/0.35)] before:transition-opacity before:duration-200 before:content-[''] group-hover/stack:before:opacity-0";

/**
 * Several pills piled up: the first in front, each next one tucked 10px
 * under the one before. Every pill is as wide as its name. Hovering the
 * stack spreads them apart.
 */
function PillStack({ items }: { items: string[] }) {
  const [front, ...rest] = items;
  if (!front) {
    return null;
  }
  return (
    <span
      className="group/stack flex shrink-0 items-center"
      aria-label={items.join(", ")}
    >
      <span
        className={cn(PILL, "relative pl-[3px]")}
        style={{ zIndex: items.length }}
      >
        <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={front} />
        {front}
      </span>
      {rest.map((item, i) => (
        <span
          key={item}
          className={cn(
            PILL,
            "relative -ml-2.5 overflow-hidden pl-[13px] transition-[margin,padding] duration-200 ease-out group-hover/stack:ml-1.5 group-hover/stack:pl-[3px]",
            STACK_SHADOW
          )}
          style={{ zIndex: rest.length - i }}
        >
          <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={item} />
          {item}
        </span>
      ))}
    </span>
  );
}

/** What happened (muted) + what matters now (primary), as one paragraph. */
function Story({ content }: { content: CardContent }) {
  return (
    <p className="text-sm">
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
  );
}

function fire(onEvent: (e: CardEvent) => void, action: CardAction) {
  return () => onEvent(action.event);
}

function isIconAction(action: CardAction) {
  return action.id === "snooze" || action.id === "not-needed";
}

/** Snooze + Not needed as ghost icons on hover, then the main move. */
function Actions({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  const snooze = content.actions.find((a) => a.id === "snooze");
  const notNeeded = content.actions.find((a) => a.id === "not-needed");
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
      {content.actions
        .filter((a) => !isIconAction(a))
        .map((action) => (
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
