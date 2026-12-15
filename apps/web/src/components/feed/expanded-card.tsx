/**
 * The EXPANDED feed card. Locked layout: "Heading" (picked 2026-12-09 after
 * two rounds of variants; the alternatives were never committed).
 *
 * The collapsed card shows just enough to decide (card-content.ts,
 * `DISCLOSURE`). Expanded is where everything else lives, top to bottom:
 *
 *   1. The subject title as a heading, with the loop's facts right under it
 *      as one row of chips: priority, people, companies, the issue or PR.
 *      Facts cluster here and nowhere else.
 *   2. Needs you: one timeline that reads past → now → next (2026-12-12).
 *      The history (folded by importance, not age: see `historyRows`)
 *      runs into a "now" step: where things stand
 *      (`now.needsYou`, nothing the history already says), then the move
 *      as an instruction ("Send Priya the fix."), where the collapsed row
 *      asks a question. The draft hangs
 *      off that step on a dashed rail, with every move in its footer, main
 *      move bottom-right. The move is plain text, no wave (the draft's
 *      Send button is the action here). No separate story paragraph: the timeline already tells it.
 *      Why: in story → history → draft, the history sat between the
 *      Agent's question and your answer, and the expanded card had dropped
 *      the question. Rejected: history above the story (a GitHub event
 *      opened the card), the Agent's line as the composer's header (history
 *      became an appendix), history as a fact chip (hid the trail).
 *   3. Every other status: the story, the history, then the moves alone.
 *
 * Carried over from the collapsed card: people and companies are pills with
 * avatars (org avatars are rounded squares); no wait time; no PR or stack
 * icons.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import { PriorityIndicator } from "@workspace/ui/components/indicator";
import { cn } from "@workspace/ui/lib/utils";
import { AlarmClock, UserPlus, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import type { CardContent } from "./card-content";
import { ORG_AVATAR, PILL, Story } from "./card-pieces";
import { can, EXAMPLE_EVENTS } from "./machine";
import type { CardEvent, CardState } from "./machine";
import type {
  AgentLine,
  FeedLoop,
  HistoryEntry,
  Priority,
} from "./mock-loops";
import { AgentText, mentionIds } from "./rich-text";

export interface ExpandedProps {
  loop: FeedLoop;
  state: CardState;
  content: CardContent;
  onEvent: (event: CardEvent) => void;
  /** Click target that collapses the card. Wraps the header. */
  onCollapse: () => void;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export function ExpandedCard(props: ExpandedProps) {
  const { loop, content, state } = props;
  const line = state.status === "needs_you" ? content.line : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Header onCollapse={props.onCollapse}>
        <div className="flex flex-col gap-2.5">
          <h2 className="text-base text-foreground-primary">
            {content.subject.title}
          </h2>
          <FactChips loop={loop} />
        </div>
      </Header>
      {line ? (
        <NeedsYouTimeline {...props} line={line} />
      ) : (
        <>
          <Story content={{ ...content, context: loop.context }} />
          <History entries={loop.history} />
          <Bottom {...props} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Facts — the cluster
// ---------------------------------------------------------------------------

const PRIORITY_LABEL: Record<Priority, string> = {
  high: "High",
  low: "Low",
  medium: "Medium",
  urgent: "Urgent",
};

/**
 * Bars for the shared `PriorityIndicator` (1 low … 3 high). The app has no
 * urgent level yet, so urgent shows full bars and the label says the rest.
 */
const PRIORITY_BARS: Record<Priority, number> = {
  high: 3,
  low: 1,
  medium: 2,
  urgent: 3,
};

/** What the loop waits on: the PR it is about, or its issue. */
function waitingOn(loop: FeedLoop) {
  if (loop.subject.kind === "pr") {
    return {
      key: `PR #${loop.subject.number}`,
      title: `${loop.subject.title} · by ${loop.subject.author}`,
    };
  }
  return loop.issue;
}

function uniqueCompanies(loop: FeedLoop) {
  return [
    ...new Set(loop.threads.map((t) => t.customer.company ?? t.customer.name)),
  ];
}

/** Every fact as one wrapping row of chips. */
function FactChips({ loop }: { loop: FeedLoop }) {
  const on = waitingOn(loop);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={cn(PILL, "pl-[3px]")}>
        {/* Same 12px box as the avatars on the other pills. */}
        <span className="flex size-3 shrink-0 items-center justify-center">
          <span className="scale-75">
            <PriorityIndicator priority={PRIORITY_BARS[loop.priority]} />
          </span>
        </span>
        {PRIORITY_LABEL[loop.priority]}
      </span>
      {loop.threads.map((t) => (
        <PersonPill key={t.id} name={t.customer.name} />
      ))}
      {uniqueCompanies(loop).map((c) => (
        <CompanyPill key={c} name={c} />
      ))}
      {on && (
        <span className={PILL} title={on.title}>
          {on.key}
        </span>
      )}
    </div>
  );
}

function PersonPill({ name }: { name: string }) {
  return (
    <span className={cn(PILL, "pl-[3px]")}>
      <Avatar variant="user" size="sm" fallback={name} />
      {name}
    </span>
  );
}

function CompanyPill({ name }: { name: string }) {
  return (
    <span className={cn(PILL, "pl-[3px]")}>
      <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={name} />
      {name}
    </span>
  );
}

// ---------------------------------------------------------------------------
// History — fold the noise, not the old
// ---------------------------------------------------------------------------

/** Past this many rows, the middle folds too. */
const MAX_ROWS = 4;

type Row =
  | { kind: "entry"; entry: HistoryEntry }
  /** A run of minor entries, folded where it happened. */
  | { kind: "minor"; key: string; entries: HistoryEntry[] }
  /** The middle, folded when there are still too many rows. */
  | { kind: "earlier"; hidden: number }
  | { kind: "fewer" };

/**
 * What the timeline shows (2026-12-12), in order:
 *   1. The first entry always shows: it's what the loop is about.
 *   2. Runs of minor entries fold in place ("1 update from the Agent").
 *      Merging repeats happens in the data (`since`), where the Agent
 *      writes it.
 *   3. If there are still more than MAX_ROWS rows, the middle folds into
 *      "N earlier updates", keeping the first row and the latest two.
 */
function historyRows(
  entries: HistoryEntry[],
  openRuns: ReadonlySet<string>,
  all: boolean
): Row[] {
  const rows: Row[] = [];
  entries.forEach((entry, i) => {
    const prev = rows.at(-1);
    if (!entry.minor || i === 0) {
      rows.push({ entry, kind: "entry" });
    } else if (prev?.kind === "minor") {
      prev.entries.push(entry);
    } else {
      rows.push({ entries: [entry], key: `${entry.at}-${i}`, kind: "minor" });
    }
  });
  const shown = rows.flatMap((row): Row[] =>
    row.kind === "minor" && openRuns.has(row.key)
      ? row.entries.map((entry) => ({ entry, kind: "entry" }))
      : [row]
  );
  if (shown.length <= MAX_ROWS) {
    return shown;
  }
  const [first, ...rest] = shown;
  if (!first) {
    return shown;
  }
  if (all) {
    return [first, { kind: "fewer" }, ...rest];
  }
  const middle = rest.slice(0, -2);
  const hidden = middle.reduce(
    (n, row) => n + (row.kind === "minor" ? row.entries.length : 1),
    0
  );
  return [first, { hidden, kind: "earlier" }, ...rest.slice(-2)];
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "1 update from the Agent" when it's all the Agent's, else "2 follow-ups". */
function minorLabel(entries: HistoryEntry[]) {
  const n = entries.length;
  return entries.every((e) => e.actor === "The Agent")
    ? `${plural(n, "update", "updates")} from the Agent`
    : plural(n, "follow-up", "follow-ups");
}

/**
 * The timeline, oldest at the top. With `now`, the history runs into one
 * more step: the loop as it stands, which the history leads to.
 */
function History({
  entries,
  now,
}: {
  entries: HistoryEntry[];
  now?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const [openRuns, setOpenRuns] = useState<ReadonlySet<string>>(new Set());
  const rows = historyRows(entries, openRuns, all);
  return (
    <ol className="flex flex-col">
      {rows.map((row, i) => {
        const last = !now && i === rows.length - 1;
        if (row.kind === "entry") {
          return (
            <TimelineItem key={`${row.entry.at}-${i}`} last={last}>
              <HistoryLine entry={row.entry} />
            </TimelineItem>
          );
        }
        let label: string;
        let onClick: () => void;
        if (row.kind === "minor") {
          label = minorLabel(row.entries);
          onClick = () => setOpenRuns(new Set(openRuns).add(row.key));
        } else if (row.kind === "earlier") {
          label = `${plural(row.hidden, "earlier update", "earlier updates")}`;
          onClick = () => setAll(true);
        } else {
          label = "Show fewer";
          onClick = () => {
            setAll(false);
            setOpenRuns(new Set());
          };
        }
        return (
          <TimelineItem key={`${row.kind}-${i}`} last={last} dot="dashed">
            <button
              type="button"
              onClick={onClick}
              className="text-sm text-foreground-secondary hover:text-foreground-primary"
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

function HistoryLine({ entry }: { entry: HistoryEntry }) {
  return (
    <p className="flex gap-2 text-sm">
      <span className="min-w-0 flex-1">
        <span className="text-foreground-primary">{entry.actor}</span>{" "}
        <span className="text-foreground-secondary">{entry.text}</span>
      </span>
      <span className="shrink-0 text-foreground-tertiary tabular-nums">
        {entry.since ? `${agoShort(entry.since)}–${ago(entry.at)}` : ago(entry.at)}
      </span>
    </p>
  );
}

/** "26h–9h ago": the range's start without the "ago". */
function agoShort(at: number) {
  return ago(at).replace(" ago", "");
}

function ago(at: number) {
  const mins = Math.max(1, Math.round((Date.now() - at) / 60_000));
  if (mins < 60) {
    return `${mins}m ago`;
  }
  const hrs = Math.round(mins / 60);
  if (hrs < 48) {
    return `${hrs}h ago`;
  }
  return `${Math.round(hrs / 24)}d ago`;
}

// ---------------------------------------------------------------------------
// Needs you — past → now → next on one rail
// ---------------------------------------------------------------------------

/**
 * The history, then the "now" step: where things stand plus the move, and
 * under it the draft that does the move. History
 * entries where the Agent drafted are left out: the draft is that step.
 */
function NeedsYouTimeline(props: ExpandedProps & { line: AgentLine }) {
  const { loop, line, content } = props;
  // The history already tells the cause and the timing, so the step says
  // only where things stand (`now.needsYou`), then the move as an
  // instruction (`line.move`): the draft that does it is right below.
  const state = content.now;
  const entries = loop.history.filter((h) => !h.drafted);
  return (
    <History
      entries={entries}
      now={
        <div className="flex flex-col gap-3">
          <p className="text-foreground-primary text-sm leading-6">
            {state && (
              <>
                <AgentText loop={loop} segments={[{ text: state }]} />{" "}
              </>
            )}
            <AgentText
              loop={loop}
              segments={[{ text: line.move }]}
              exclude={mentionIds(state)}
            />
          </p>
          <Draft {...props} />
        </div>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Bottom — the action part: draft + moves, always last
// ---------------------------------------------------------------------------

/** "Needs you" gets the composer with the moves in its footer; every other
 * status gets the moves alone. */
function Bottom(props: ExpandedProps) {
  if (props.state.status === "needs_you") {
    return <Draft {...props} />;
  }
  return <ActionBar {...props} />;
}

/**
 * The composer. One draft per customer: a group gets a recipient pill per
 * thread and an "N of M" count, and the editor shows the selected one. No draft →
 * an empty editor and the reason there's none.
 */
function Draft(
  props: ExpandedProps
) {
  const { loop } = props;
  const { ready } = loop;
  const many = ready.kind === "draft" && (ready.count ?? 1) > 1;
  const [current, setCurrent] = useState(0);
  const thread = loop.threads[current];
  const recipients = many
    ? loop.threads.map((t) => t.customer.name)
    : [
        ready.kind === "draft"
          ? ready.to
          : (loop.threads[0]?.customer.name ?? ""),
      ];

  let body = "";
  if (ready.kind === "draft") {
    body =
      many && thread
        ? `Hi ${thread.customer.name.split(" ")[0]},\n\n${ready.body}`
        : ready.body;
  }

  return (
    <div className="flex flex-col rounded-md border bg-background-secondary">
      <div className="flex items-center gap-1.5 px-3 pt-2.5 text-sm">
        <span className="text-foreground-secondary">To</span>
        {recipients.map((name, i) =>
          many ? (
            <button
              key={name}
              type="button"
              onClick={() => setCurrent(i)}
              className={cn(
                PILL,
                "pl-[3px]",
                i === current
                  ? "border-foreground-tertiary"
                  : "opacity-60 hover:opacity-100"
              )}
            >
              <Avatar variant="user" size="sm" fallback={name} />
              {name}
            </button>
          ) : (
            <PersonPill key={name} name={name} />
          )
        )}
        {many && (
          <span className="ml-auto text-foreground-tertiary text-xs tabular-nums">
            {current + 1} of {recipients.length}
          </span>
        )}
      </div>
      <textarea
        key={`${loop.id}-${current}`}
        defaultValue={body}
        placeholder={
          ready.kind === "nothing"
            ? `${ready.reason}. Write your reply…`
            : undefined
        }
        className="field-sizing-content min-h-24 w-full resize-none bg-transparent px-3 py-2.5 text-sm text-foreground-primary outline-none placeholder:text-foreground-tertiary"
      />
      <div className="px-2 pb-2">
        <ActionBar {...props} />
      </div>
    </div>
  );
}

const SNOOZE = EXAMPLE_EVENTS.SNOOZE;
const ASSIGN = EXAMPLE_EVENTS.ASSIGN;
const NOT_NEEDED: CardEvent = { type: "MARK_NOT_NEEDED" };

/**
 * Every move, main one last (bottom-right). The main one comes from
 * `content.actions` (Send all 3, Nudge Ana, Undo…); the rest show only when
 * the machine accepts them.
 */
function ActionBar({ state, content, onEvent }: ExpandedProps) {
  const primary = content.actions.find((a) => a.emphasis === "primary");
  const others = content.actions.filter(
    (a) => a !== primary && !["snooze", "not-needed"].includes(a.id)
  );
  // No draft: the collapsed card's main move opens this card. Here the
  // composer is already open, so the move is to send what you wrote.
  const main =
    primary?.event.type === "EXPAND"
      ? { ...primary, event: { type: "SEND" } as CardEvent, label: "Send" }
      : primary;
  return (
    <div className="flex items-center gap-0.5">
      {can(state, SNOOZE) && (
        <ActionButton size="sm" variant="ghost" onClick={() => onEvent(SNOOZE)}>
          <AlarmClock className="size-3.5" />
          Snooze
        </ActionButton>
      )}
      {can(state, ASSIGN) && (
        <ActionButton size="sm" variant="ghost" onClick={() => onEvent(ASSIGN)}>
          <UserPlus className="size-3.5" />
          Assign
        </ActionButton>
      )}
      {can(state, NOT_NEEDED) && (
        <ActionButton
          size="sm"
          variant="ghost"
          onClick={() => onEvent(NOT_NEEDED)}
        >
          <X className="size-3.5" />
          Not needed
        </ActionButton>
      )}
      <div className="ml-auto flex items-center gap-1">
        {others.map((a) => (
          <ActionButton
            key={a.id}
            size="sm"
            variant="secondary"
            onClick={() => onEvent(a.event)}
          >
            {a.label}
          </ActionButton>
        ))}
        {main && can(state, main.event) && (
          <ActionButton
            size="sm"
            variant={content.tone === "ask" ? "primary" : "secondary"}
            onClick={() => onEvent(main.event)}
          >
            {main.label}
          </ActionButton>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

/** The variant's header; clicking it collapses the card. */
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
      <div className="pointer-events-none relative [&_button]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
}
