/**
 * The COLLAPSED feed card. The needs-you row is locked to "Who first + ask"
 * (2026-12-10, see README.md).
 *
 * WHAT a card shows per status is fixed in card-content.ts (`DISCLOSURE`).
 * This file only decides HOW, with two shapes:
 *
 * - `NeedsYouRow` (needs_you, sending): cardless. One paragraph in the
 *   Agent's words, no button: the lead (person first, stakes in words), then
 *   the ask, a question marked by a faint wavy underline that IS the main
 *   move (`InlineAsk`). Snooze / Not needed are ghost icons on hover. People,
 *   companies, issues and PRs are mention chips with hover cards
 *   (rich-text.tsx). Without an Agent line (sending, or a loop that has
 *   none) it falls back to context (muted) + now with the buttons, so Undo
 *   stays visible. Rows are separated by dividers in feed-list.tsx; no
 *   border or background.
 * - `QuietRow` (agent_working, snoozed, handled, done): one line, subject +
 *   what's happening or how it ended. Actions show on hover.
 *
 * Clicking a row swaps it for the expanded card (expanded-card.tsx),
 * a surface frame that sits 12px outside the row. One card is expanded at a
 * time (use-feed.ts). Clicking the expanded card's header, or Escape,
 * collapses it.
 *
 * `SubjectMark` is the face: one customer → their avatar. A group of threads
 * or a PR gets no mark at all; a single avatar never stands in for a group.
 */

import { ActionButton } from "@workspace/ui/components/button";
import { SurfaceFrame } from "@workspace/ui/components/surface-frame";
import { AlarmClock, X } from "lucide-react";
import { useEffect, useState } from "react";

import { cardContent } from "./card-content";
import { SubjectMark } from "./card-pieces";
import { ExpandedCard } from "./expanded-card";
import { AgentText, mentionIds } from "./rich-text";
import type { CardAction, CardContent } from "./card-content";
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
  onSelect: () => void;
}

type RowProps = FeedCardProps & { content: CardContent };

export function FeedCard(props: FeedCardProps) {
  const { state, onEvent, onSelect } = props;
  const content = useCardContent(props.loop, state);
  const Row = QUIET_STATUSES.has(state.status) ? QuietRow : NeedsYouRow;
  const expanded = state.view === "expanded";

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

  if (expanded) {
    return (
      <SurfaceFrame
        radius="lg"
        elevation="sm"
        className="-mx-3 my-2 p-4 before:bg-background-tertiary"
      >
        <ExpandedCard
          {...props}
          content={content}
          onCollapse={() => {
            onSelect();
            onEvent({ type: "COLLAPSE" });
          }}
        />
      </SurfaceFrame>
    );
  }

  return (
    <div className="group/row relative">
      <div
        aria-hidden
        className="-inset-x-3 pointer-events-none absolute inset-y-0 rounded-lg bg-foreground-primary/[0.03] opacity-0 group-hover/row:opacity-100"
      />
      <button
        type="button"
        aria-expanded={false}
        aria-label="Expand card"
        onClick={() => {
          onSelect();
          onEvent({ type: "EXPAND" });
        }}
        className="-inset-x-3 absolute inset-y-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        <Row {...props} content={content} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Needs you (and sending)
// ---------------------------------------------------------------------------

function NeedsYouRow({ loop, content, onEvent }: RowProps) {
  const line = content.line;

  // Rows without an Agent line (sending, or a loop that has none) keep the
  // button: sending needs its Undo visible.
  if (!line) {
    const segments = [
      ...(content.context
        ? [{ className: "text-foreground-secondary", text: content.context }]
        : []),
      { className: "text-foreground-primary", text: content.now },
    ];
    return (
      <div className="group/card flex items-end gap-4 px-1 py-4">
        <p className="min-w-0 flex-1 text-sm leading-6">
          <AgentText loop={loop} segments={segments} />
        </p>
        <Actions content={content} onEvent={onEvent} />
      </div>
    );
  }

  // No button: the ask itself is the control. Snooze / Not needed stay as
  // ghost icons on hover.
  const main = content.actions.find(
    (a) => a.emphasis === "primary" && !isIconAction(a)
  );
  return (
    <div className="group/card flex items-end gap-4 px-1 py-4">
      <p className="min-w-0 flex-1 text-foreground-primary text-sm leading-6">
        <AgentText loop={loop} segments={[{ text: line.lead }]} />{" "}
        <InlineAsk
          label={main?.label}
          onAct={() => main && onEvent(main.event)}
        >
          <AgentText
            loop={loop}
            segments={[{ text: line.ask }]}
            exclude={mentionIds(line.lead)}
          />
        </InlineAsk>
      </p>
      <div className="opacity-0 group-hover/card:opacity-100">
        <IconActions content={content} onEvent={onEvent} />
      </div>
    </div>
  );
}

/**
 * The wave under the ask, as a background tile rather than a wavy
 * text-decoration: a decoration restarts its phase on every text run and
 * skips inline-blocks, so it broke apart around mention chips. A background
 * on the ask's span runs unbroken under text, chips and avatars alike.
 * Data URIs can't read CSS variables, so the color is baked in per theme:
 * the primary text color at 50% at rest, 60% and a touch thicker on hover.
 */
function wave(stroke: string, opacity: number, width: number) {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='4' height='3'><path d='M0 1.5 Q1 0.2 2 1.5 T4 1.5' fill='none' stroke='${stroke}' stroke-opacity='${opacity}' stroke-width='${width}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const ASK_WAVES = {
  "--wave": wave("black", 0.5, 0.5),
  "--wave-hover": wave("black", 0.6, 0.75),
  "--wave-dark": wave("white", 0.5, 0.5),
  "--wave-dark-hover": wave("white", 0.6, 0.75),
} as React.CSSProperties;

/**
 * The Agent's ask, and the row's main move: click it (or Enter) to act.
 * Marked by a hairline wave under the words, faint at rest and stronger on
 * hover (2026-12-11; see README.md for what was rejected).
 *
 * A span with role=button, not a <button>: it holds mention chips, which are
 * their own hover targets, so a click on a chip doesn't fire the action.
 */
function InlineAsk({
  label,
  onAct,
  children,
}: {
  label?: string;
  onAct: () => void;
  children: React.ReactNode;
}) {
  return (
    <span
      role="button"
      tabIndex={0}
      title={label}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("[data-mention]")) {
          onAct();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onAct();
        }
      }}
      style={ASK_WAVES}
      className="pointer-events-auto cursor-pointer bg-(image:--wave) bg-bottom bg-repeat-x bg-size-[4px_3px] pb-px text-foreground-primary outline-none hover:bg-(image:--wave-hover) focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring dark:bg-(image:--wave-dark) dark:hover:bg-(image:--wave-dark-hover)"
    >
      {children}
    </span>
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
      <div className="opacity-0 group-hover/card:opacity-100">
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

function fire(onEvent: (e: CardEvent) => void, action: CardAction) {
  return () => onEvent(action.event);
}

function isIconAction(action: CardAction) {
  return action.id === "snooze" || action.id === "not-needed";
}

/** Snooze + Not needed as ghost icons. */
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
    <div className="flex">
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

/** Snooze + Not needed as ghost icons on hover, then the main move. */
function Actions({
  content,
  onEvent,
}: {
  content: CardContent;
  onEvent: (e: CardEvent) => void;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <div className="opacity-0 group-hover/card:opacity-100">
        <IconActions content={content} onEvent={onEvent} />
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
