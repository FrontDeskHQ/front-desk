/**
 * The EXPANDED feed card. Locked layout: "Heading" (picked 2026-12-09 after
 * two rounds of variants; the alternatives were never committed).
 *
 * The collapsed card shows just enough to decide. Expanded is where everything
 * else lives, top to bottom:
 *
 *   1. The title as a heading, with the facts right under it as one row of
 *      chips: priority, people (they open the thread), the issue or PR.
 *   2. Needs you: one timeline that reads past → now → next (2026-12-12). The
 *      history (folded by importance, not age: see `rowsOf`) runs into a "now"
 *      step: where things stand, then the move as an instruction ("Send Priya
 *      the fix."), where the collapsed row asks a question. What does the move
 *      hangs off that step on a dashed rail: the draft, or the decision.
 *   3. Every other standing: one line, the history, then its move.
 *
 * Why, and what was rejected: README.md.
 */

import { Link } from "@tanstack/react-router";
import { formatExternalEntityLabel } from "@workspace/schemas/external-issue";
import { loopPrioritySchema } from "@workspace/schemas/loops";
import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import {
  PriorityIndicator,
  priorityText,
} from "@workspace/ui/components/indicator";
import { cn } from "@workspace/ui/lib/utils";
import { useState } from "react";
import type { ReactNode } from "react";

import { buildThreadParam } from "~/utils/thread";

import { CardMoves, QuietMove } from "./action-bar";
import { PILL } from "./card-pieces";
import { cardTextOf, decisionLabel, decisionOf, quietLine } from "./card-text";
import { DraftComposer } from "./draft-composer";
import { customerOf, threadsOf, useFeedData } from "./feed-loop";
import type { FeedAction, FeedLoop } from "./feed-loop";
import { historyOf } from "./history";
import type { HistoryLine } from "./history";
import { movesFor } from "./moves";
import { repliesOf } from "./replies";
import { AgentText, mentionIds } from "./rich-text";
import { Sending } from "./sending";
import type { FeedItem, Standing } from "./standing";
import { StoppedNote } from "./stopped-note";
import { ago } from "./times";

export function ExpandedCard({
  loop,
  onCollapse,
  standing,
}: FeedItem & { onCollapse: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <Header onCollapse={onCollapse}>
        <div className="flex flex-col gap-2.5">
          <div className="flex items-start gap-2">
            <h2 className="min-w-0 flex-1 text-base text-foreground-primary">
              {loop.title}
            </h2>
            {/* Pulled up so the icons sit on the title's line. */}
            <div className="-my-1 -mr-1.5">
              <CardMoves loop={loop} standing={standing} withAssign />
            </div>
          </div>
          <FactChips loop={loop} />
        </div>
      </Header>
      <Body loop={loop} standing={standing} />
    </div>
  );
}

function Body({ loop, standing }: FeedItem) {
  const data = useFeedData();
  switch (standing.kind) {
    case "needs_you": {
      return (
        <History loop={loop} now={<NextStep loop={loop} {...standing} />} />
      );
    }
    case "sending": {
      return (
        <History
          loop={loop}
          now={<Sending loop={loop} standing={standing} />}
        />
      );
    }
    default: {
      return (
        <>
          <p className="text-foreground-primary text-sm">
            {quietLine(loop, standing, data)}
          </p>
          <History loop={loop} />
          <div className="flex justify-end empty:hidden">
            <QuietMove loop={loop} standing={standing} />
          </div>
        </>
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Facts: the cluster
// ---------------------------------------------------------------------------

/** Every fact as one wrapping row of chips. */
function FactChips({ loop }: { loop: FeedLoop }) {
  const { entities } = useFeedData();
  const threads = threadsOf(loop);
  const linked = new Set(
    threads.flatMap(({ externalIssueId, externalPrId }) => [
      externalIssueId,
      externalPrId,
    ])
  );
  const priorities: readonly string[] = loopPrioritySchema.options;
  const priority = priorities.indexOf(loop.priority ?? "") + 1;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {priority > 0 && (
        <span className={cn(PILL, "pl-[3px]")}>
          {/* Same 12px box as the avatars on the other pills. */}
          <span className="flex size-3 shrink-0 items-center justify-center">
            <span className="scale-75">
              <PriorityIndicator priority={priority} />
            </span>
          </span>
          {priorityText[priority]}
        </span>
      )}
      {threads.map((thread) => {
        const { name } = customerOf(thread);
        return (
          <Link
            key={thread.id}
            to="/app/threads/$id"
            params={{ id: buildThreadParam(thread) }}
            title={`Open “${thread.name}”`}
            className={cn(PILL, "pl-[3px] hover:border-foreground-tertiary")}
          >
            <Avatar variant="user" size="sm" fallback={name} />
            {name}
          </Link>
        );
      })}
      {[...linked].map((key) => {
        const entity = key ? entities.get(key) : undefined;
        return (
          entity && (
            <a
              key={entity.id}
              href={entity.url}
              target="_blank"
              rel="noreferrer"
              title={entity.title}
              className={cn(PILL, "hover:border-foreground-tertiary")}
            >
              {formatExternalEntityLabel(entity)}
            </a>
          )
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// History: fold the noise, not the old
// ---------------------------------------------------------------------------

/** Past this many rows, the middle folds too. */
const MAX_ROWS = 4;

type Row =
  | { kind: "line"; line: HistoryLine }
  /** A run of minor lines, folded where it happened. */
  | { key: string; kind: "minor"; lines: HistoryLine[] }
  /** The middle, folded when there are still too many rows. */
  | { hidden: number; kind: "earlier" }
  | { kind: "fewer" };

/**
 * What the timeline shows (2026-12-12), in order:
 *   1. The first line always shows: it's what the loop is about.
 *   2. Runs of minor lines fold in place ("1 update from the Agent").
 *   3. If there are still more than MAX_ROWS rows, the middle folds into
 *      "N earlier updates", keeping the first row and the latest two.
 */
const rowsOf = (
  lines: HistoryLine[],
  { openRuns, showsAll }: { openRuns: ReadonlySet<string>; showsAll: boolean }
): Row[] => {
  const rows: Row[] = [];
  for (const [index, line] of lines.entries()) {
    const previous = rows.at(-1);
    if (!line.isMinor || index === 0) {
      rows.push({ kind: "line", line });
    } else if (previous?.kind === "minor") {
      previous.lines.push(line);
    } else {
      rows.push({ key: line.id, kind: "minor", lines: [line] });
    }
  }
  const shown = rows.flatMap((row): Row[] =>
    row.kind === "minor" && openRuns.has(row.key)
      ? row.lines.map((line) => ({ kind: "line", line }))
      : [row]
  );
  const [first, ...rest] = shown;
  if (!first || shown.length <= MAX_ROWS) {
    return shown;
  }
  if (showsAll) {
    return [first, { kind: "fewer" }, ...rest];
  }
  const hidden = rest
    .slice(0, -2)
    .reduce((n, row) => n + (row.kind === "minor" ? row.lines.length : 1), 0);
  return [first, { hidden, kind: "earlier" }, ...rest.slice(-2)];
};

const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

const minorLabel = (lines: HistoryLine[]): string => {
  const updates = plural(lines.length, "update", "updates");
  return lines.every(({ actor }) => actor === "The Agent")
    ? `${updates} from the Agent`
    : plural(lines.length, "small change", "small changes");
};

/**
 * The timeline, oldest at the top. With `now`, the history runs into one
 * more step: the loop as it stands, which the history leads to.
 */
function History({ loop, now }: { loop: FeedLoop; now?: ReactNode }) {
  const [showsAll, setShowsAll] = useState(false);
  const [openRuns, setOpenRuns] = useState<ReadonlySet<string>>(new Set());
  const rows = rowsOf(historyOf(loop, useFeedData()), { openRuns, showsAll });
  const foldOf = (row: Exclude<Row, { kind: "line" }>) => {
    switch (row.kind) {
      case "minor": {
        return {
          label: minorLabel(row.lines),
          toggle: () => setOpenRuns(new Set(openRuns).add(row.key)),
        };
      }
      case "earlier": {
        return {
          label: plural(row.hidden, "earlier update", "earlier updates"),
          toggle: () => setShowsAll(true),
        };
      }
      default: {
        return {
          label: "Show fewer",
          toggle: () => {
            setShowsAll(false);
            setOpenRuns(new Set());
          },
        };
      }
    }
  };
  return (
    <ol className="flex flex-col">
      {rows.map((row, i) => {
        const last = !now && i === rows.length - 1;
        if (row.kind === "line") {
          return (
            <TimelineItem key={row.line.id} last={last}>
              <Line line={row.line} />
            </TimelineItem>
          );
        }
        const { label, toggle } = foldOf(row);
        return (
          <TimelineItem key={`${row.kind}-${i}`} last={last} dot="dashed">
            <button
              type="button"
              onClick={toggle}
              className="text-foreground-secondary text-sm hover:text-foreground-primary"
            >
              {label}
            </button>
          </TimelineItem>
        );
      })}
      {now && (
        <TimelineItem dot="now" last>
          {now}
        </TimelineItem>
      )}
    </ol>
  );
}

/**
 * One step on the rail. `dot`: a past entry (filled), the fold row (dashed
 * ring), or now (a ring in the primary text color, on a 24px line so it
 * centers on the Agent's text). The rail runs solid between past steps;
 * below now it turns dashed, because what hangs there hasn't happened.
 */
function TimelineItem({
  children,
  last,
  dot = "past",
}: {
  children: ReactNode;
  last?: boolean;
  dot?: "past" | "dashed" | "now";
}) {
  const now = dot === "now";
  return (
    <li className={cn("relative flex gap-3", !now && "pb-2.5")}>
      {now ? (
        <span className="absolute top-4.5 bottom-0 left-[3.5px] border-border-primary border-l border-dashed" />
      ) : (
        !last && (
          <span className="absolute top-3.5 bottom-0 left-[3.5px] w-px bg-border-primary" />
        )
      )}
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          dot === "past" && "mt-[7px] bg-foreground-tertiary",
          dot === "dashed" &&
            "mt-[7px] border border-foreground-tertiary border-dashed",
          now && "mt-2 border-[1.5px] border-foreground-primary"
        )}
      />
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

/** A merged line opens to what each of them said. */
function Line({ line }: { line: HistoryLine }) {
  const [isOpen, setIsOpen] = useState(false);
  const { actor, at, parts, text } = line;
  const [first] = parts;
  const words = (
    <>
      <span className="text-foreground-primary">{actor}</span>{" "}
      <span className="text-foreground-secondary">{text}</span>
    </>
  );
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2 text-sm">
        {first ? (
          <button
            type="button"
            aria-expanded={isOpen}
            onClick={() => setIsOpen(!isOpen)}
            className="min-w-0 flex-1 text-left [&:hover>span]:text-foreground-primary"
          >
            {words}
          </button>
        ) : (
          <p className="min-w-0 flex-1">{words}</p>
        )}
        <span className="shrink-0 text-foreground-tertiary tabular-nums">
          {first && ago(first.at) !== ago(at)
            ? `${ago(first.at).replace(" ago", "")}–${ago(at)}`
            : ago(at)}
        </span>
      </div>
      {isOpen && (
        <div className="flex flex-col gap-1 border-l pl-3">
          {parts.map((part) => (
            <Line key={part.id} line={part} />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Needs you: past → now → next on one rail
// ---------------------------------------------------------------------------

/** Where things stand plus the move, and under it what does the move. */
function NextStep({
  ask,
  loop,
}: { loop: FeedLoop } & Extract<Standing, { kind: "needs_you" }>) {
  const { move, now } = cardTextOf(loop, ask);
  const action = decisionOf(loop, ask);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-foreground-primary text-sm leading-6">
          {now && (
            <>
              <AgentText loop={loop} text={now} />{" "}
            </>
          )}
          <AgentText loop={loop} text={move} exclude={mentionIds(now)} />
        </p>
        <StoppedNote loop={loop} ask={ask} />
      </div>
      {action ? (
        <Decision loop={loop} action={action} />
      ) : (
        <DraftComposer loop={loop} replies={repliesOf(loop, ask)} />
      )}
    </div>
  );
}

/** A suggested change to the loop: why, and yes or no. */
function Decision({ action, loop }: { action: FeedAction; loop: FeedLoop }) {
  const moves = movesFor(loop);
  return (
    <div className="flex items-end gap-4">
      <p className="min-w-0 flex-1 text-foreground-secondary text-sm">
        {action.reason}
      </p>
      <div className="flex shrink-0 items-center gap-1">
        <ActionButton
          size="sm"
          variant="secondary"
          onClick={() => moves.reject(action)}
        >
          Reject
        </ActionButton>
        <ActionButton
          size="sm"
          variant="primary"
          onClick={() => moves.accept(action)}
        >
          {decisionLabel(loop, action)}
        </ActionButton>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

/** Clicking it collapses the card. */
function Header({
  onCollapse,
  children,
}: {
  onCollapse: () => void;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded
        aria-label="Collapse card"
        onClick={onCollapse}
        className="-inset-x-4 -top-4 absolute bottom-0 cursor-pointer rounded-t-lg outline-none"
      />
      <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
}
