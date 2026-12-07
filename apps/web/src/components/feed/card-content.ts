/**
 * Derives what a card shows from (loop content × machine state).
 *
 * Every variant in collapsed-card-variants.tsx renders this same content in a
 * different layout, so comparing variants compares layout, not copy. Actions
 * are only offered when the machine accepts their event (`can()`), so the UI
 * can never offer a move the machine would reject.
 */

import { can } from "./machine";
import type { CardEvent, CardState } from "./machine";
import type { FeedLoop, LoopKind, Priority } from "./mock-loops";

export interface CardAction {
  id: string;
  label: string;
  event: CardEvent;
  emphasis: "primary" | "quiet";
}

export interface CardNote {
  text: string;
  tone: "muted" | "progress" | "success";
}

export interface CardContent {
  headline: string;
  /** Status-specific line (snoozed until, sending, sent…). Absent when the headline says it all. */
  note?: CardNote;
  /** First `primary` action is the card's main move. Quiet ones show on hover. */
  actions: CardAction[];
  /** False for statuses where the headline is history, not a request. */
  isActionable: boolean;
  /** Wait time, or null once the loop is closed (nobody is waiting any more). */
  wait: string | null;
}

export const KIND_LABEL: Record<LoopKind, string> = {
  customer_waiting: "Customer waiting",
  escalation: "Escalation",
  fix_shipped: "Fix shipped",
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
  const candidates = actionsFor(loop, state);
  const actions = candidates.filter((a) => can(state, a.event));
  const content = baseContent(loop, state, actions, now);
  const closed = state.status === "handled" || state.status === "done";
  return {
    ...content,
    wait: closed ? null : formatWait(loop.waitingSince, now),
  };
}

function baseContent(
  loop: FeedLoop,
  state: CardState,
  actions: CardAction[],
  now: number
): Omit<CardContent, "wait"> {
  switch (state.status) {
    case "needs_you": {
      return { actions, headline: loop.copy.needsYou, isActionable: true };
    }
    case "sending": {
      const secs = Math.max(0, Math.ceil((state.undoUntil - now) / 1000));
      return {
        actions,
        headline: loop.copy.needsYou,
        isActionable: true,
        note: {
          text: `Sending to ${loop.ready.kind === "draft" ? loop.ready.to : "the customer"} in ${secs}s`,
          tone: "progress",
        },
      };
    }
    case "agent_working": {
      return { actions, headline: loop.copy.agentWorking, isActionable: false };
    }
    case "snoozed": {
      return {
        actions,
        headline: loop.copy.needsYou,
        isActionable: false,
        note: {
          text: `Snoozed until ${state.until.label}`,
          tone: "muted",
        },
      };
    }
    case "handled": {
      return { actions, headline: loop.copy.handled, isActionable: false };
    }
    case "done": {
      const text =
        state.outcome === "sent"
          ? `You sent it to ${loop.ready.kind === "draft" ? loop.ready.to : "the customer"}`
          : state.outcome === "not_needed"
            ? "You marked this not needed"
            : `You assigned this to ${state.assignedTo ?? "someone else"}`;
      return {
        actions,
        headline: loop.copy.needsYou,
        isActionable: false,
        note: { text, tone: state.outcome === "sent" ? "success" : "muted" },
      };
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
