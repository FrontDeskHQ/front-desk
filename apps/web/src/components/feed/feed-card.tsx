/**
 * The COLLAPSED feed card. The needs-you row is locked to "Who first + ask"
 * (2026-12-10, see README.md).
 *
 * - `NeedsYouRow`: cardless. One paragraph in the Agent's words, no button: the
 *   lead (person first, stakes in words), then the ask, a question marked by a
 *   faint wavy underline that IS the main move (`InlineAsk`). The other moves
 *   are ghost icons on hover. While a reply is on its way, the row is the
 *   countdown with Undo.
 * - `QuietRow` (everything else): one line, the title and what's happening or
 *   how it ended. Its move shows on hover.
 *
 * Clicking a row swaps it for the expanded card (expanded-card.tsx), a surface
 * frame that sits 12px outside the row. Clicking the expanded card's header, or
 * Escape, collapses it.
 */

import { SurfaceFrame } from "@workspace/ui/components/surface-frame";
import { useEffect } from "react";

import { CardMoves, QuietMove } from "./action-bar";
import { LoopMark } from "./card-pieces";
import { cardTextOf, decisionOf, quietLine } from "./card-text";
import { ExpandedCard } from "./expanded-card";
import { useFeedData } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";
import { movesFor } from "./moves";
import { isReady, repliesOf, textOf, toSend } from "./replies";
import { AgentText, mentionIds } from "./rich-text";
import { Sending } from "./sending";
import type { FeedItem, Standing } from "./standing";
import { StoppedNote } from "./stopped-note";

export interface FeedCardProps extends FeedItem {
  isExpanded: boolean;
  onExpandedChange: (isExpanded: boolean) => void;
}

export function FeedCard({
  isExpanded,
  loop,
  onExpandedChange,
  standing,
}: FeedCardProps) {
  useEffect(() => {
    if (!isExpanded) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      const isInMenu =
        event.target instanceof Element && event.target.closest("[role=menu]");
      if (event.key === "Escape" && !isInMenu) {
        onExpandedChange(false);
      }
    };
    // Captured, because the editor keeps its keys to itself.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isExpanded, onExpandedChange]);

  if (isExpanded) {
    return (
      <SurfaceFrame
        radius="lg"
        elevation="sm"
        className="-mx-3 my-2 p-4 before:bg-background-tertiary"
      >
        <ExpandedCard
          loop={loop}
          standing={standing}
          onCollapse={() => onExpandedChange(false)}
        />
      </SurfaceFrame>
    );
  }

  const expand = () => onExpandedChange(true);
  return (
    <div className="group/row relative">
      <div
        aria-hidden
        className="-inset-x-3 pointer-events-none absolute inset-y-0 rounded-lg bg-foreground-primary/[0.03] opacity-0 group-hover/row:opacity-100"
      />
      <button
        type="button"
        aria-expanded={false}
        aria-label={`Expand: ${loop.title}`}
        onClick={expand}
        className="-inset-x-3 absolute inset-y-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        <Row loop={loop} standing={standing} onExpand={expand} />
      </div>
    </div>
  );
}

function Row({
  loop,
  onExpand,
  standing,
}: FeedItem & { onExpand: () => void }) {
  switch (standing.kind) {
    case "needs_you": {
      return (
        <NeedsYouRow loop={loop} standing={standing} onExpand={onExpand} />
      );
    }
    case "sending": {
      return (
        <div className="px-1 py-4">
          <Sending loop={loop} standing={standing} />
        </div>
      );
    }
    default: {
      return <QuietRow loop={loop} standing={standing} />;
    }
  }
}

// ---------------------------------------------------------------------------
// Needs you
// ---------------------------------------------------------------------------

/**
 * What a yes to the question does. A question that can't be answered with one
 * click, because somebody has to write or read first, opens the card.
 */
const answerYes = (
  loop: FeedLoop,
  { ask }: Extract<Standing, { kind: "needs_you" }>
): (() => void) | null => {
  const action = decisionOf(loop, ask);
  if (action) {
    return () => movesFor(loop).accept(action);
  }
  const replies = repliesOf(loop, ask);
  return replies.length > 0 && replies.every(isReady)
    ? () =>
        movesFor(loop).send(
          replies.map((reply) => toSend(reply, textOf(reply)))
        )
    : null;
};

function NeedsYouRow({
  loop,
  onExpand,
  standing,
}: {
  loop: FeedLoop;
  onExpand: () => void;
  standing: Extract<Standing, { kind: "needs_you" }>;
}) {
  const { ask, lead } = cardTextOf(loop, standing.ask);
  return (
    <div className="group/card flex items-end gap-4 px-1 py-4">
      <div className="min-w-0 flex-1">
        <p className="text-foreground-primary text-sm leading-6">
          <AgentText loop={loop} text={lead} />{" "}
          <InlineAsk onAct={answerYes(loop, standing) ?? onExpand}>
            <AgentText loop={loop} text={ask} exclude={mentionIds(lead)} />
          </InlineAsk>
        </p>
        <StoppedNote loop={loop} ask={standing.ask} />
      </div>
      <div className="opacity-0 focus-within:opacity-100 group-hover/card:opacity-100 has-data-popup-open:opacity-100">
        <CardMoves loop={loop} standing={standing} />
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
  children,
  onAct,
}: {
  children: React.ReactNode;
  onAct: () => void;
}) {
  return (
    <span
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- a <button> can't wrap like text
      role="button"
      tabIndex={0}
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
// Quiet row: everything that isn't asking for a decision
// ---------------------------------------------------------------------------

function QuietRow({ loop, standing }: FeedItem) {
  return (
    <div className="group/card flex min-h-10 items-center gap-2 px-1 py-1.5 text-sm">
      <LoopMark loop={loop} />
      <span className="max-w-[40%] shrink-0 truncate text-foreground-primary">
        {loop.title}
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground-secondary">
        {quietLine(loop, standing, useFeedData())}
      </span>
      <div className="flex items-center opacity-0 focus-within:opacity-100 group-hover/card:opacity-100 has-data-popup-open:opacity-100">
        <CardMoves loop={loop} standing={standing} />
        <QuietMove loop={loop} standing={standing} />
      </div>
    </div>
  );
}
