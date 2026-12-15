import { ActionButton } from "@workspace/ui/components/button";
import { AlarmClock, UserPlus, X } from "lucide-react";

import type { CardContent } from "./card-content";
import { can, EXAMPLE_EVENTS } from "./machine";
import type { CardEvent, CardState } from "./machine";

const SNOOZE = EXAMPLE_EVENTS.SNOOZE;
const ASSIGN = EXAMPLE_EVENTS.ASSIGN;
const NOT_NEEDED: CardEvent = { type: "MARK_NOT_NEEDED" };

/**
 * Snooze, Assign and Not needed as ghost icons, for the expanded card's
 * top-right corner (2026-12-15). Each shows only when the machine accepts it.
 */
export function CardMoves({
  state,
  onEvent,
}: {
  state: CardState;
  onEvent: (event: CardEvent) => void;
}) {
  return (
    <div className="flex shrink-0 items-center">
      {can(state, SNOOZE) && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip="Snooze until tomorrow 9am"
          onClick={() => onEvent(SNOOZE)}
        >
          <AlarmClock className="size-3.5" />
        </ActionButton>
      )}
      {can(state, ASSIGN) && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip="Assign"
          onClick={() => onEvent(ASSIGN)}
        >
          <UserPlus className="size-3.5" />
        </ActionButton>
      )}
      {can(state, NOT_NEEDED) && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip="Not needed"
          onClick={() => onEvent(NOT_NEEDED)}
        >
          <X className="size-3.5" />
        </ActionButton>
      )}
    </div>
  );
}

/**
 * The moves under the draft or the story: the main one last
 * (bottom-right). Snooze, Assign and Not needed live in `CardMoves`. The main one comes from
 * `content.actions` (Send all 3, Nudge Ana, Undo…), shown only when the
 * machine accepts it.
 *
 * The composer passes `mainLabel` when the recipients changed ("Send 2",
 * "Nudge Maya") and `mainDisabled` when nobody is left.
 */
export function ActionBar({
  state,
  content,
  onEvent,
  mainLabel,
  mainDisabled,
}: {
  state: CardState;
  content: CardContent;
  onEvent: (event: CardEvent) => void;
  mainLabel?: string;
  mainDisabled?: boolean;
}) {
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
      <div className="ml-auto flex min-w-0 items-center gap-1">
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
            disabled={mainDisabled}
            onClick={() => onEvent(main.event)}
          >
            {mainLabel ?? main.label}
          </ActionButton>
        )}
      </div>
    </div>
  );
}
