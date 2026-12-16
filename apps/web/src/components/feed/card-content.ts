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
 *                 subject  now  context  latest  ready  line
 *   needs_you        ✓      ✓     ✓        ✓       ✓      ✓
 *   sending          ✓      ✓     -        -       -      -
 *   agent_working    ✓      ✓     -        -       -      -
 *   snoozed          ✓      ✓     -        -       -      -
 *   handled          ✓      ✓     -        -       -      -
 *   done             ✓      ✓     -        -       -      -
 *
 * `line` is the Agent's own sentence for the row (person first, stakes in
 * words, ends on a question). When there is one, the needs-you row shows it
 * instead of context + now.
 *
 * Not shown at all (removed 2026-12-08): wait time, and links such as
 * "#1851", "3 threads" or "by Ana · open 3d · fixes ENG-421".
 *
 * `latest` and `ready` are offered for "needs you"; a variant may still leave
 * them out. Actions are only offered when the machine accepts their event
 * (`can()`), so the UI never offers a move the machine rejects.
 */

import { defaultRecipients, firstName } from "./contacts";
import { can } from "./machine";
import type { CardEvent, CardState, CardStatus } from "./machine";
import type {
  AgentLine,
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
  /** The last couple of history entries. */
  latest: boolean;
  /** What the Agent prepared (draft preview or why there's none). */
  ready: boolean;
  /** The Agent's line for the row (`FeedLoop.agentLine`). */
  line: boolean;
}

const NONE: Disclosure = {
  context: false,
  latest: false,
  line: false,
  ready: false,
};

export const DISCLOSURE: Record<CardStatus, Disclosure> = {
  agent_working: NONE,
  done: NONE,
  handled: NONE,
  needs_you: {
    context: true,
    latest: true,
    line: true,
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
  /** Every distinct company (or the name, when there's no company). */
  companies: string[];
}

export interface CardContent {
  subject: SubjectView;
  /** What matters now. Present in every status. */
  now: string;
  /** How loud the card is: an ask, something in flight, or a receipt. */
  tone: "ask" | "progress" | "receipt";
  context?: string;
  latest?: HistoryEntry[];
  ready?: Ready;
  line?: AgentLine;
  /** First non-quiet action is the card's main move. */
  actions: CardAction[];
}

export const PRIORITY_RANK: Record<Priority, number> = {
  high: 1,
  low: 3,
  medium: 2,
  urgent: 0,
};

export function subjectView(loop: FeedLoop): SubjectView {
  const people = loop.threads.map((t) => t.customer);
  const [first] = loop.threads;
  if (!first) {
    throw new Error(`Loop ${loop.id} has no threads`);
  }
  const companies = [...new Set(people.map((p) => p.company ?? p.name))];
  switch (loop.subject.kind) {
    case "thread": {
      return {
        kind: "thread",
        people,
        ref: `#${first.shortId}`,
        title: first.title,
        companies,
      };
    }
    case "group": {
      return {
        kind: "group",
        people,
        ref: loop.issue?.key ?? `${loop.threads.length} threads`,
        title: loop.subject.title,
        companies,
      };
    }
    case "pr": {
      return {
        kind: "pr",
        people,
        ref: `PR #${loop.subject.number}`,
        title: loop.subject.title,
        companies,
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
  return {
    actions,
    context: show.context ? loop.context : undefined,
    latest: show.latest ? loop.history.slice(-2) : undefined,
    line: show.line ? loop.agentLine : undefined,
    now: text,
    ready: show.ready ? loop.ready : undefined,
    subject: subjectView(loop),
    tone,
  };
}

/** "Priya", "Lena, Sam and Ivy". The Agent's pick; the expanded card's
 * recipient changes stay local to it (prototype). */
function draftTarget(loop: FeedLoop) {
  const names = defaultRecipients(loop).map((c) => firstName(c.person));
  if (names.length === 0) {
    return "the customer";
  }
  const last = names.pop();
  return names.length ? `${names.join(", ")} and ${last}` : (last ?? "");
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
