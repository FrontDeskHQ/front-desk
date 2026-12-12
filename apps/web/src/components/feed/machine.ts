/**
 * ============================================================================
 *  FEED CARD STATE MACHINE
 * ============================================================================
 *
 *  This file is the source of truth for how a feed card behaves. Every card in
 *  the feed is one loop (something someone is owed that hasn't happened yet),
 *  and every card holds exactly one `CardState`. The UI never mutates card
 *  state directly: it sends a `CardEvent` to `transition()` and renders what
 *  comes back. If `transition()` returns `null`, the event is not allowed in
 *  the current state and nothing happens.
 *
 *  When you change behavior, edit `TRANSITIONS` (below) first, then keep the
 *  table in this comment and README.md in step. Components only read state
 *  and send events.
 *
 *  Two independent regions:
 *
 *  1. STATUS — where the loop stands relative to the current user.
 *
 *     from            event                 to
 *     ─────────────   ───────────────────   ─────────────────────────────
 *     agent_working   AGENT_NEEDS_YOU       needs_you
 *     agent_working   TAKE_OVER             needs_you
 *     agent_working   AGENT_CLOSED_LOOP     handled
 *     needs_you       SEND                  sending   (undo window starts)
 *     needs_you       MARK_NOT_NEEDED       done      (outcome: not_needed)
 *     needs_you       ASSIGN                done      (outcome: reassigned)
 *     needs_you       SNOOZE                snoozed   (until time or event)
 *     needs_you       HAND_BACK             agent_working
 *     needs_you       AGENT_CLOSED_LOOP     handled
 *     sending         UNDO                  needs_you
 *     sending         UNDO_WINDOW_ELAPSED   done      (outcome: sent)
 *     snoozed         SNOOZE_ENDED          needs_you
 *     snoozed         AGENT_CLOSED_LOOP     handled
 *     handled         UNDO                  needs_you
 *     handled         LOOP_REOPENED         agent_working
 *     done            UNDO                  needs_you (guard: outcome ≠ sent)
 *     done            LOOP_REOPENED         agent_working
 *
 *     Anything not in this table is rejected (transition returns null).
 *
 *     agent_working  The Agent is working the loop on its own (chasing an
 *                    engineer, waiting on a timer). Nothing for you yet.
 *     needs_you      The Agent brought you in. Something is ready for your
 *                    decision (a draft to send) or the Agent is stuck.
 *     sending        You hit Send. The message is held for an undo window,
 *                    then commits. The card stays where it was meanwhile.
 *     snoozed        You parked it until a time or an event.
 *     handled        The Agent closed the loop without you. Undo-able.
 *     done           You closed it: sent, not needed, or reassigned away.
 *
 *  2. VIEW — how the card is drawn. Orthogonal to status.
 *
 *        collapsed ──EXPAND──▶ expanded ──COLLAPSE──▶ collapsed
 *
 *     The expanded card's content isn't designed yet; its body is a
 *     placeholder. One card at a time is a feed rule, enforced in use-feed.ts.
 *
 *  Event sources:
 *     system/Agent  AGENT_NEEDS_YOU, AGENT_CLOSED_LOOP, LOOP_REOPENED,
 *                   SNOOZE_ENDED (time or event fired), UNDO_WINDOW_ELAPSED
 *     user          TAKE_OVER, HAND_BACK, SEND, MARK_NOT_NEEDED, ASSIGN,
 *                   SNOOZE, SNOOZE_ENDED (unsnooze), UNDO, EXPAND, COLLAPSE
 *
 *  This is a prototype. All data is mocked; nothing here talks to the API.
 * ============================================================================
 */

// ---------------------------------------------------------------------------
// Status region
// ---------------------------------------------------------------------------

export const CARD_STATUSES = [
  "agent_working",
  "needs_you",
  "sending",
  "snoozed",
  "handled",
  "done",
] as const;

export type CardStatus = (typeof CARD_STATUSES)[number];

/** What a snooze waits for: a point in time, or an external event. */
export type SnoozeUntil =
  | { kind: "time"; at: number; label: string }
  | { kind: "event"; label: string };

/** How a loop the user closed was closed. */
export type DoneOutcome = "sent" | "not_needed" | "reassigned";

/**
 * Status plus the context that only exists in that status. Keeping context on
 * the variant (not as optional fields on one object) makes illegal states
 * unrepresentable: a `needs_you` card cannot carry a stale `snoozedUntil`.
 */
export type StatusState =
  | { status: "agent_working" }
  | { status: "needs_you" }
  | { status: "sending"; undoUntil: number }
  | { status: "snoozed"; until: SnoozeUntil }
  | { status: "handled" }
  | { status: "done"; outcome: DoneOutcome; assignedTo?: string };

// ---------------------------------------------------------------------------
// View region
// ---------------------------------------------------------------------------

export type CardView = "collapsed" | "expanded";

// ---------------------------------------------------------------------------
// Full card state
// ---------------------------------------------------------------------------

export type CardState = StatusState & { view: CardView };

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export type CardEvent =
  // system / Agent
  | { type: "AGENT_NEEDS_YOU" }
  | { type: "AGENT_CLOSED_LOOP" }
  | { type: "LOOP_REOPENED" }
  | { type: "UNDO_WINDOW_ELAPSED" }
  // user
  | { type: "TAKE_OVER" }
  | { type: "HAND_BACK" }
  | { type: "SEND" }
  | { type: "MARK_NOT_NEEDED" }
  | { type: "ASSIGN"; to: string }
  | { type: "SNOOZE"; until: SnoozeUntil }
  | { type: "SNOOZE_ENDED" }
  | { type: "UNDO" }
  // view
  | { type: "EXPAND" }
  | { type: "COLLAPSE" };

export type CardEventType = CardEvent["type"];

/** How long a sent message can be pulled back. */
export const UNDO_WINDOW_MS = 5000;

// ---------------------------------------------------------------------------
// Transition function — THE machine
// ---------------------------------------------------------------------------

/**
 * THE TRANSITION TABLE. `TRANSITIONS[status][event]` gives the next status.
 * A missing entry means the event is rejected in that status.
 *
 * Each handler gets the current state narrowed to its status and the event
 * narrowed to its type, so payloads (`event.until`, `state.outcome`) are typed.
 * A handler may return `null` to reject on a guard.
 */
type Handler<S extends CardStatus, E extends StatusEventType> = (
  state: Extract<StatusState, { status: S }>,
  event: Extract<CardEvent, { type: E }>,
  now: number
) => StatusState | null;

type StatusEventType = Exclude<CardEventType, "EXPAND" | "COLLAPSE">;

type TransitionTable = {
  [S in CardStatus]: { [E in StatusEventType]?: Handler<S, E> };
};

export const TRANSITIONS: TransitionTable = {
  agent_working: {
    AGENT_CLOSED_LOOP: () => ({ status: "handled" }),
    AGENT_NEEDS_YOU: () => ({ status: "needs_you" }),
    TAKE_OVER: () => ({ status: "needs_you" }),
  },

  needs_you: {
    // The Agent can still close it while it waits on you (e.g. the customer
    // wrote "never mind, found it").
    AGENT_CLOSED_LOOP: () => ({ status: "handled" }),
    ASSIGN: (_s, e) => ({
      assignedTo: e.to,
      outcome: "reassigned",
      status: "done",
    }),
    HAND_BACK: () => ({ status: "agent_working" }),
    MARK_NOT_NEEDED: () => ({ outcome: "not_needed", status: "done" }),
    SEND: (_s, _e, now) => ({
      status: "sending",
      undoUntil: now + UNDO_WINDOW_MS,
    }),
    SNOOZE: (_s, e) => ({ status: "snoozed", until: e.until }),
  },

  sending: {
    UNDO: () => ({ status: "needs_you" }),
    UNDO_WINDOW_ELAPSED: () => ({ outcome: "sent", status: "done" }),
  },

  snoozed: {
    AGENT_CLOSED_LOOP: () => ({ status: "handled" }),
    SNOOZE_ENDED: () => ({ status: "needs_you" }),
  },

  handled: {
    LOOP_REOPENED: () => ({ status: "agent_working" }),
    // Undoing the Agent's action hands the loop to you.
    UNDO: () => ({ status: "needs_you" }),
  },

  done: {
    LOOP_REOPENED: () => ({ status: "agent_working" }),
    // Guard: a sent message is out the door once the undo window closed.
    UNDO: (s) => (s.outcome === "sent" ? null : { status: "needs_you" }),
  },
};

/**
 * Returns the next state, or `null` when `event` is not allowed in `state`.
 * Pure: no clocks except the `now` you pass in, no side effects.
 */
export function transition(
  state: CardState,
  event: CardEvent,
  now: number = Date.now()
): CardState | null {
  // View region: independent of status.
  if (event.type === "EXPAND") {
    return state.view === "collapsed" ? { ...state, view: "expanded" } : null;
  }
  if (event.type === "COLLAPSE") {
    return state.view === "expanded" ? { ...state, view: "collapsed" } : null;
  }

  // The table is typed per (status, event) pair; looking it up with the
  // runtime pair loses that pairing, so widen the handler once here.
  const handler = TRANSITIONS[state.status][event.type] as
    | ((s: StatusState, e: CardEvent, now: number) => StatusState | null)
    | undefined;
  const next = handler ? handler(state, event, now) : null;
  return next ? { ...next, view: state.view } : null;
}

// ---------------------------------------------------------------------------
// Helpers for UI and controls
// ---------------------------------------------------------------------------

export function can(state: CardState, event: CardEvent): boolean {
  return transition(state, event) !== null;
}

/**
 * A representative event of each type, with placeholder payloads. Lets the
 * controls ask `can(state, EXAMPLE_EVENTS.SNOOZE)` without inventing payloads.
 */
export const EXAMPLE_EVENTS: {
  [T in CardEventType]: Extract<CardEvent, { type: T }>;
} = {
  AGENT_CLOSED_LOOP: { type: "AGENT_CLOSED_LOOP" },
  AGENT_NEEDS_YOU: { type: "AGENT_NEEDS_YOU" },
  ASSIGN: { to: "Jordan", type: "ASSIGN" },
  COLLAPSE: { type: "COLLAPSE" },
  EXPAND: { type: "EXPAND" },
  HAND_BACK: { type: "HAND_BACK" },
  LOOP_REOPENED: { type: "LOOP_REOPENED" },
  MARK_NOT_NEEDED: { type: "MARK_NOT_NEEDED" },
  SEND: { type: "SEND" },
  SNOOZE: {
    type: "SNOOZE",
    until: {
      at: Date.now() + 18 * 3_600_000,
      kind: "time",
      label: "tomorrow 9am",
    },
  },
  SNOOZE_ENDED: { type: "SNOOZE_ENDED" },
  TAKE_OVER: { type: "TAKE_OVER" },
  UNDO: { type: "UNDO" },
  UNDO_WINDOW_ELAPSED: { type: "UNDO_WINDOW_ELAPSED" },
};

export const EVENT_SOURCE: Record<CardEventType, "system" | "user" | "view"> = {
  AGENT_CLOSED_LOOP: "system",
  AGENT_NEEDS_YOU: "system",
  ASSIGN: "user",
  COLLAPSE: "view",
  EXPAND: "view",
  HAND_BACK: "user",
  LOOP_REOPENED: "system",
  MARK_NOT_NEEDED: "user",
  SEND: "user",
  SNOOZE: "user",
  SNOOZE_ENDED: "system",
  TAKE_OVER: "user",
  UNDO: "user",
  UNDO_WINDOW_ELAPSED: "system",
};

const DEFAULT_STATUS_STATE: {
  [S in CardStatus]: (now: number) => Extract<StatusState, { status: S }>;
} = {
  agent_working: () => ({ status: "agent_working" }),
  done: () => ({ outcome: "not_needed", status: "done" }),
  handled: () => ({ status: "handled" }),
  needs_you: () => ({ status: "needs_you" }),
  sending: (now) => ({ status: "sending", undoUntil: now + UNDO_WINDOW_MS }),
  snoozed: () => ({
    status: "snoozed",
    until: { kind: "event", label: "PR #881 merges" },
  }),
};

/**
 * A default, valid `StatusState` for each status. Only the dev controls use
 * this, to jump a card straight into a status without walking the machine.
 */
export function defaultStatusState(
  status: CardStatus,
  now = Date.now()
): StatusState {
  return DEFAULT_STATUS_STATE[status](now);
}

// ---------------------------------------------------------------------------
// Feed grouping — derived from status, never stored
// ---------------------------------------------------------------------------

export const FEED_GROUPS = [
  { foldedByDefault: false, id: "needs_you", label: "Needs you" },
  { foldedByDefault: false, id: "agent_on_it", label: "Agent's on it" },
  { foldedByDefault: true, id: "snoozed", label: "Snoozed" },
  { foldedByDefault: true, id: "handled", label: "Handled by the Agent" },
  { foldedByDefault: true, id: "done", label: "Done by you" },
] as const;

export type FeedGroupId = (typeof FEED_GROUPS)[number]["id"];

const GROUP_FOR_STATUS: Record<CardStatus, FeedGroupId> = {
  agent_working: "agent_on_it",
  done: "done",
  handled: "handled",
  needs_you: "needs_you",
  // Stays in place during the undo window so nothing jumps.
  sending: "needs_you",
  snoozed: "snoozed",
};

export function groupFor(status: CardStatus): FeedGroupId {
  return GROUP_FOR_STATUS[status];
}
