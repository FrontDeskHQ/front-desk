/**
 * Derives what a collapsed card shows from (loop content × machine state).
 *
 * The one decision that lives here is DISCLOSURE: which parts of a loop a
 * collapsed card shows in each status. Variants decide layout only; they
 * render whatever `cardContent()` returns and nothing else, so comparing
 * variants compares layout, never information.
 *
 * The rule behind the table: only "needs you" asks for a decision from the
 * collapsed card, so only it carries context. Every other status is a
 * receipt: the subject plus one line of what's happening or how it ended.
 * History never shows in full collapsed; the expanded card owns it.
 *
 *                 subject  now  context  links  overdue  latest  ready
 *   needs_you        ✓      ✓     ✓        ✓       ✓       ✓       ✓
 *   sending          ✓      ✓     -        -       -       -       -
 *   agent_working    ✓      ✓     -        -       ✓       -       -
 *   snoozed          ✓      ✓     -        -       -       -       -
 *   handled          ✓      ✓     -        -       -       -       -
 *   done             ✓      ✓     -        -       -       -       -
 *
 * Wait time is noise until it matters: `overdue` is only set once the loop
 * is past its reply goal (REPLY_GOAL_HOURS, a stand-in for real SLAs).
 * `links` are written for a person, not a database: "#1851" for one thread,
 * "3 threads" for a group, "by Ana · open 3d" for a PR.
 *
 * `latest` and `ready` are offered for "needs you"; a variant may still leave
 * them out. Actions are only offered when the machine accepts their event
 * (`can()`), so the UI never offers a move the machine rejects.
 */

import { can } from "./machine";
import type { CardEvent, CardState, CardStatus } from "./machine";
import type {
  FeedLoop,
  HistoryEntry,
  Person,
  Priority,
  Ready,
  Subject,
} from "./mock-loops";

export interface Disclosure {
  /** What happened so far. */
  context: boolean;
  /** Where it lives, in human terms ("3 threads", "by Ana · open 3d"). */
  links: boolean;
  /** How long someone has waited, only once past the reply goal. */
  overdue: boolean;
  /** The last couple of history entries. */
  latest: boolean;
  /** What the Agent prepared (draft preview or why there's none). */
  ready: boolean;
}

const NONE: Disclosure = {
  context: false,
  latest: false,
  links: false,
  overdue: false,
  ready: false,
};

export const DISCLOSURE: Record<CardStatus, Disclosure> = {
  agent_working: { ...NONE, overdue: true },
  done: NONE,
  handled: NONE,
  needs_you: {
    context: true,
    latest: true,
    links: true,
    overdue: true,
    ready: true,
  },
  sending: NONE,
  snoozed: NONE,
};

export interface CardAction {
  id: string;
  label: string;
  event: CardEvent;
  emphasis: "primary" | "quiet";
}

/**
 * The card's face. One person owed → that person. Several → the problem or
 * PR, with people collapsed to their companies. No single avatar stands in
 * for a group.
 */
export interface SubjectView {
  kind: Subject["kind"];
  title: string;
  /** "#1851", "ENG-412", "PR #874". */
  ref: string;
  people: Person[];
  /** "Priya Nair · Lumen Health", or "Acme, Northwind, Globex". */
  who: string;
}

export interface CardContent {
  subject: SubjectView;
  /** What matters now. Present in every status. */
  now: string;
  /** How loud the card is: an ask, something in flight, or a receipt. */
  tone: "ask" | "progress" | "receipt";
  context?: string;
  links?: string[];
  /** Set only when past the reply goal. */
  overdue?: { waited: string; goal: string };
  latest?: HistoryEntry[];
  ready?: Ready;
  /** First non-quiet action is the card's main move. */
  actions: CardAction[];
}

/** Reply goal per priority, in hours. Stand-in until loops carry real SLAs. */
export const REPLY_GOAL_HOURS: Record<Priority, number> = {
  high: 4,
  low: 72,
  medium: 24,
  urgent: 1,
};

export const PRIORITY_RANK: Record<Priority, number> = {
  high: 1,
  low: 3,
  medium: 2,
  urgent: 0,
};

/** Compact wait: "47m", "3h", "2d". */
export function formatWait(since: number, now = Date.now()): string {
  const mins = Math.max(1, Math.round((now - since) / 60_000));
  if (mins < 60) {
    return `${mins}m`;
  }
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    return `${hours}h`;
  }
  return `${Math.round(hours / 24)}d`;
}

export function subjectView(loop: FeedLoop): SubjectView {
  const people = loop.threads.map((t) => t.customer);
  const [first] = loop.threads;
  if (!first) {
    throw new Error(`Loop ${loop.id} has no threads`);
  }
  const companies = people.map((p) => p.company ?? p.name);
  const plural =
    companies.length <= 3
      ? companies.join(", ")
      : `${companies.length} customers`;
  switch (loop.subject.kind) {
    case "thread": {
      return {
        kind: "thread",
        people,
        ref: `#${first.shortId}`,
        title: first.title,
        who: first.customer.company
          ? `${first.customer.name} · ${first.customer.company}`
          : first.customer.name,
      };
    }
    case "group": {
      return {
        kind: "group",
        people,
        ref: loop.issue?.key ?? `${loop.threads.length} threads`,
        title: loop.subject.title,
        who: plural,
      };
    }
    case "pr": {
      return {
        kind: "pr",
        people,
        ref: `PR #${loop.subject.number}`,
        title: loop.subject.title,
        who: plural,
      };
    }
    default: {
      const exhaustive: never = loop.subject;
      return exhaustive;
    }
  }
}

const SNOOZE_TOMORROW: CardEvent = {
  type: "SNOOZE",
  until: {
    at: Date.now() + 18 * 3_600_000,
    kind: "time",
    label: "tomorrow 9am",
  },
};

export function cardContent(
  loop: FeedLoop,
  state: CardState,
  now = Date.now()
): CardContent {
  const show = DISCLOSURE[state.status];
  const actions = actionsFor(loop, state).filter((a) => can(state, a.event));
  const { text, tone } = nowFor(loop, state, now);
  const goalHours = REPLY_GOAL_HOURS[loop.priority];
  const isOverdue = now - loop.waitingSince > goalHours * 3_600_000;
  return {
    actions,
    context: show.context ? loop.context : undefined,
    latest: show.latest ? loop.history.slice(-2) : undefined,
    now: text,
    ready: show.ready ? loop.ready : undefined,
    links: show.links ? linksFor(loop, now) : undefined,
    overdue:
      show.overdue && isOverdue
        ? {
            goal: formatWait(now - goalHours * 3_600_000, now),
            waited: formatWait(loop.waitingSince, now),
          }
        : undefined,
    subject: subjectView(loop),
    tone,
  };
}

/** Where the loop lives, phrased for a person scanning the feed. */
function linksFor(loop: FeedLoop, now: number): string[] {
  const issue = loop.issue ? [loop.issue.key] : [];
  switch (loop.subject.kind) {
    case "thread": {
      return [`#${loop.threads[0]?.shortId}`, ...issue];
    }
    case "group": {
      return [`${loop.threads.length} threads`, ...issue];
    }
    case "pr": {
      const author = loop.subject.author.split(" ")[0];
      return [
        `by ${author}`,
        `open ${formatWait(loop.subject.openedAt, now)}`,
        ...(loop.issue ? [`fixes ${loop.issue.key}`] : []),
      ];
    }
    default: {
      const exhaustive: never = loop.subject;
      return exhaustive;
    }
  }
}

function draftTarget(loop: FeedLoop) {
  return loop.ready.kind === "draft" ? loop.ready.to : "the customer";
}

function nowFor(
  loop: FeedLoop,
  state: CardState,
  now: number
): { text: string; tone: CardContent["tone"] } {
  switch (state.status) {
    case "needs_you": {
      return { text: loop.now.needsYou, tone: "ask" };
    }
    case "sending": {
      const secs = Math.max(0, Math.ceil((state.undoUntil - now) / 1000));
      return {
        text: `Sending to ${draftTarget(loop)} in ${secs}s.`,
        tone: "progress",
      };
    }
    case "agent_working": {
      return { text: loop.now.agentWorking, tone: "progress" };
    }
    case "snoozed": {
      return { text: `Until ${state.until.label}.`, tone: "receipt" };
    }
    case "handled": {
      return { text: loop.now.handled, tone: "receipt" };
    }
    case "done": {
      const text =
        state.outcome === "sent"
          ? `You sent it to ${draftTarget(loop)}.`
          : state.outcome === "not_needed"
            ? "You marked this not needed."
            : `You assigned this to ${state.assignedTo ?? "someone else"}.`;
      return { text, tone: "receipt" };
    }
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

function actionsFor(loop: FeedLoop, state: CardState): CardAction[] {
  switch (state.status) {
    case "needs_you": {
      // No draft means there's nothing to send: the primary move opens the card.
      const primary: CardAction =
        loop.ready.kind === "draft"
          ? {
              emphasis: "primary",
              event: { type: "SEND" },
              id: "send",
              label: loop.primaryLabel,
            }
          : {
              emphasis: "primary",
              event: { type: "EXPAND" },
              id: "open",
              label: loop.primaryLabel,
            };
      return [
        primary,
        {
          emphasis: "quiet",
          event: SNOOZE_TOMORROW,
          id: "snooze",
          label: "Snooze",
        },
        {
          emphasis: "quiet",
          event: { type: "MARK_NOT_NEEDED" },
          id: "not-needed",
          label: "Not needed",
        },
      ];
    }
    case "sending": {
      return [
        {
          emphasis: "primary",
          event: { type: "UNDO" },
          id: "undo",
          label: "Undo",
        },
      ];
    }
    case "agent_working": {
      return [
        {
          emphasis: "quiet",
          event: { type: "TAKE_OVER" },
          id: "take-over",
          label: "Take over",
        },
      ];
    }
    case "snoozed": {
      return [
        {
          emphasis: "quiet",
          event: { type: "SNOOZE_ENDED" },
          id: "unsnooze",
          label: "Unsnooze",
        },
      ];
    }
    case "handled":
    case "done": {
      return [
        {
          emphasis: "quiet",
          event: { type: "UNDO" },
          id: "undo",
          label: "Undo",
        },
      ];
    }
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}
