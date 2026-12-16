/**
 * Runs the feed card machine (machine.ts) for every card in the feed.
 *
 * - `send(cardId, event)` is the only way the UI changes a card. It goes
 *   through `transition()`; rejected events are logged and ignored.
 * - `force(cardId, status)` is a DEV-ONLY escape hatch for the controls panel.
 *   It skips the machine to jump a card into any status. Product UI must never
 *   call it.
 * - Only one card is expanded at a time. That's a feed rule, not a card
 *   rule, so it lives here: an accepted EXPAND collapses every other card.
 * - Timers (the undo window) are side effects, so they live here, not in the
 *   pure machine. They fire ordinary events (`UNDO_WINDOW_ELAPSED`).
 */

import { useCallback, useEffect, useMemo, useReducer } from "react";

import { defaultStatusState, transition } from "./machine";
import type { CardEvent, CardState, CardStatus } from "./machine";
import type { FeedLoop } from "./mock-loops";

export interface LogEntry {
  id: number;
  at: number;
  cardId: string;
  event: CardEvent["type"] | "FORCE" | "RESET";
  from: CardStatus | null;
  to: CardStatus | null;
  accepted: boolean;
}

interface FeedStoreState {
  cards: Record<string, CardState>;
  log: LogEntry[];
}

type Action =
  | { type: "send"; cardId: string; event: CardEvent; now: number }
  | { type: "force"; cardId: string; status: CardStatus; now: number }
  | { type: "reset"; loops: FeedLoop[]; now: number };

const LOG_LIMIT = 30;
let logSeq = 0;

function initialCards(loops: FeedLoop[]): Record<string, CardState> {
  return Object.fromEntries(loops.map((loop) => [loop.id, loop.initialState]));
}

function appendLog(log: LogEntry[], entry: Omit<LogEntry, "id">): LogEntry[] {
  logSeq += 1;
  return [{ ...entry, id: logSeq }, ...log].slice(0, LOG_LIMIT);
}

/** One card is expanded at a time: expanding one collapses the rest. */
function collapseAll(cards: Record<string, CardState>) {
  return Object.fromEntries(
    Object.entries(cards).map(([id, card]) => [
      id,
      card.view === "expanded" ? { ...card, view: "collapsed" as const } : card,
    ])
  );
}

function reducer(state: FeedStoreState, action: Action): FeedStoreState {
  switch (action.type) {
    case "send": {
      const current = state.cards[action.cardId];
      if (!current) {
        return state;
      }
      const next = transition(current, action.event, action.now);
      const log = appendLog(state.log, {
        accepted: next !== null,
        at: action.now,
        cardId: action.cardId,
        event: action.event.type,
        from: current.status,
        to: next?.status ?? null,
      });
      if (!next) {
        return { ...state, log };
      }
      return {
        cards: {
          ...(action.event.type === "EXPAND"
            ? collapseAll(state.cards)
            : state.cards),
          [action.cardId]: next,
        },
        log,
      };
    }
    case "force": {
      const current = state.cards[action.cardId];
      if (!current) {
        return state;
      }
      const next: CardState = {
        ...defaultStatusState(action.status, action.now),
        view: current.view,
      };
      return {
        cards: { ...state.cards, [action.cardId]: next },
        log: appendLog(state.log, {
          accepted: true,
          at: action.now,
          cardId: action.cardId,
          event: "FORCE",
          from: current.status,
          to: action.status,
        }),
      };
    }
    case "reset": {
      return {
        cards: initialCards(action.loops),
        log: appendLog([], {
          accepted: true,
          at: action.now,
          cardId: "*",
          event: "RESET",
          from: null,
          to: null,
        }),
      };
    }
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function useFeed(loops: FeedLoop[], options: { autoTimers: boolean }) {
  const [state, dispatch] = useReducer(reducer, loops, (l) => ({
    cards: initialCards(l),
    log: [],
  }));

  const send = useCallback((cardId: string, event: CardEvent) => {
    dispatch({ cardId, event, now: Date.now(), type: "send" });
  }, []);

  const force = useCallback((cardId: string, status: CardStatus) => {
    dispatch({ cardId, now: Date.now(), status, type: "force" });
  }, []);

  const reset = useCallback(() => {
    dispatch({ loops, now: Date.now(), type: "reset" });
  }, [loops]);

  // Undo-window timers. One per card currently in `sending`.
  const sendingDeadlines = useMemo(
    () =>
      Object.entries(state.cards).flatMap(([id, card]) =>
        card.status === "sending" ? [[id, card.undoUntil] as const] : []
      ),
    [state.cards]
  );

  useEffect(() => {
    if (!options.autoTimers) {
      return;
    }
    const timers = sendingDeadlines.map(([id, until]) =>
      setTimeout(
        () => send(id, { type: "UNDO_WINDOW_ELAPSED" }),
        Math.max(0, until - Date.now())
      )
    );
    return () => {
      for (const t of timers) {
        clearTimeout(t);
      }
    };
  }, [sendingDeadlines, options.autoTimers, send]);

  return { cards: state.cards, force, log: state.log, reset, send };
}

export type FeedStore = ReturnType<typeof useFeed>;
