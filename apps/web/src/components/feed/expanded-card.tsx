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
 *   2. The story: what happened + what matters now.
 *   3. The history, folded to the latest two entries; the rest sit behind
 *      one "N more updates" row.
 *   4. The action part, always last: the draft (needs you) with every move
 *      in its footer, main move bottom-right. Other statuses: moves only.
 *
 * Carried over from the collapsed card: people and companies are pills with
 * avatars (org avatars are rounded squares); no wait time; no PR or stack
 * icons.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { AlarmClock, UserPlus, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import type { CardContent } from "./card-content";
import { ORG_AVATAR, PILL, Story } from "./card-pieces";
import { can, EXAMPLE_EVENTS } from "./machine";
import type { CardEvent, CardState } from "./machine";
import type { FeedLoop, HistoryEntry, Priority } from "./mock-loops";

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
  const { loop, content } = props;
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
      <Story content={{ ...content, context: loop.context }} />
      <History entries={loop.history} />
      <Bottom {...props} />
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
      <span className={PILL}>{PRIORITY_LABEL[loop.priority]}</span>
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
// History — main bits, the rest folded
// ---------------------------------------------------------------------------

type Row =
  | { kind: "entry"; entry: HistoryEntry }
  | { kind: "more"; count: number };

/** The latest two entries; everything before them becomes one "more" row. */
function foldRows(entries: HistoryEntry[], all: boolean): Row[] {
  const hidden = all ? 0 : Math.max(0, entries.length - 2);
  const rows: Row[] = entries
    .slice(hidden)
    .map((entry) => ({ entry, kind: "entry" }));
  return hidden > 0 ? [{ count: hidden, kind: "more" }, ...rows] : rows;
}

function History({ entries }: { entries: HistoryEntry[] }) {
  const [all, setAll] = useState(false);
  const rows = foldRows(entries, all);
  return (
    <ol className="flex flex-col">
      {rows.map((row, i) => {
        const last = i === rows.length - 1;
        if (row.kind === "more") {
          return (
            <TimelineItem key={`more-${i}`} last={last} dashed>
              <button
                type="button"
                onClick={() => setAll(true)}
                className="text-sm text-foreground-secondary hover:text-foreground-primary"
              >
                {row.count} more {row.count === 1 ? "update" : "updates"}
              </button>
            </TimelineItem>
          );
        }
        return (
          <TimelineItem key={`${row.entry.at}-${i}`} last={last}>
            <HistoryLine entry={row.entry} />
          </TimelineItem>
        );
      })}
      {all && entries.length > 2 && (
        <li className="pl-5">
          <button
            type="button"
            onClick={() => setAll(false)}
            className="text-sm text-foreground-secondary hover:text-foreground-primary"
          >
            Show less
          </button>
        </li>
      )}
    </ol>
  );
}

function TimelineItem({
  children,
  last,
  dashed,
}: {
  children: ReactNode;
  last?: boolean;
  dashed?: boolean;
}) {
  return (
    <li className="relative flex gap-3 pb-2.5">
      {!last && (
        <span className="absolute top-3.5 bottom-0 left-[3.5px] w-px bg-border-primary" />
      )}
      <span
        className={cn(
          "mt-[7px] size-2 shrink-0 rounded-full",
          dashed
            ? "border border-foreground-tertiary border-dashed"
            : "bg-foreground-tertiary"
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
        {ago(entry.at)}
      </span>
    </p>
  );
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
 * thread, and the editor shows the selected one ("Review each"). No draft →
 * an empty editor and the reason there's none.
 */
function Draft(props: ExpandedProps) {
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
