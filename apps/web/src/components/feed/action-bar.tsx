import { undoableEntries } from "@workspace/schemas/loop-history";
import { Avatar } from "@workspace/ui/components/avatar";
import { ActionButton } from "@workspace/ui/components/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from "@workspace/ui/components/menu";
import { AlarmClock, Undo2, UserPlus, X } from "lucide-react";

import { useFeedData } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";
import { describeEntry, inSentence } from "./history";
import { movesFor } from "./moves";
import type { Standing } from "./standing";
import { snoozeOptions } from "./times";

/**
 * What the reader did last, while nothing else has happened since. Once the loop
 * is done, also the Agent closing it: what else the Agent did has its Undo in
 * the timeline.
 */
export const useUndo = (loop: FeedLoop, standing: Standing) => {
  const data = useFeedData();
  const entry = undoableEntries(loop.history).find(
    ({ entry: { userId, ...done } }) =>
      userId === data.userId ||
      (standing.kind === "done" &&
        userId === null &&
        done.type === "action_executed" &&
        done.change.kind === "set_resolution")
  );
  if (!entry) {
    return null;
  }
  const { actor, text } = describeEntry(loop, entry.entry, data);
  return {
    label: `Undo: ${inSentence(actor)} ${text}`,
    run: () => movesFor(loop).undo(entry.id),
  };
};

/**
 * Undo, Snooze, Assign and Not needed as ghost icons: on hover on a row, always
 * in the expanded card's top-right corner (2026-12-15). Each shows only where
 * it does something.
 */
export function CardMoves({
  loop,
  standing,
  withAssign = false,
}: {
  loop: FeedLoop;
  standing: Standing;
  withAssign?: boolean;
}) {
  const undo = useUndo(loop, standing);
  const moves = movesFor(loop);
  const isOpen =
    standing.kind === "needs_you" || standing.kind === "agent_on_it";
  return (
    <div className="flex shrink-0 items-center">
      {undo && isOpen && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip={undo.label}
          aria-label="Undo"
          onClick={() => undo.run()}
        >
          <Undo2 className="size-3.5" />
        </ActionButton>
      )}
      {isOpen && <SnoozeMenu onSnooze={(until) => moves.snooze(until)} />}
      {withAssign && (isOpen || standing.kind === "snoozed") && (
        <AssignMenu loop={loop} />
      )}
      {isOpen && (
        <ActionButton
          size="sm"
          variant="ghost"
          tooltip="Not needed"
          aria-label="Not needed"
          onClick={() => moves.markNotNeeded()}
        >
          <X className="size-3.5" />
        </ActionButton>
      )}
    </div>
  );
}

function SnoozeMenu({ onSnooze }: { onSnooze: (until: Date) => void }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <ActionButton
            size="sm"
            variant="ghost"
            tooltip="Snooze"
            aria-label="Snooze"
          >
            <AlarmClock className="size-3.5" />
          </ActionButton>
        }
      />
      <MenuContent positionerProps={{ align: "end" }}>
        {snoozeOptions().map(({ label, until }) => (
          <MenuItem key={label} onClick={() => onSnooze(until)}>
            {label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function AssignMenu({ loop }: { loop: FeedLoop }) {
  const { members } = useFeedData();
  const others = [...members].filter(
    ([id, { isActive }]) => isActive && id !== loop.ownerUserId
  );
  if (others.length === 0) {
    return null;
  }
  return (
    <Menu>
      <MenuTrigger
        render={
          <ActionButton
            size="sm"
            variant="ghost"
            tooltip="Assign"
            aria-label="Assign"
          >
            <UserPlus className="size-3.5" />
          </ActionButton>
        }
      />
      <MenuContent positionerProps={{ align: "end" }}>
        {others.map(([id, { image, name }]) => (
          <MenuItem key={id} onClick={() => movesFor(loop).assign(id)}>
            <Avatar variant="user" size="md" fallback={name} src={image} />
            {name}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

/** The one button that a loop which doesn't need you can have. */
export function QuietMove({
  loop,
  standing,
}: {
  loop: FeedLoop;
  standing: Standing;
}) {
  const undo = useUndo(loop, standing);
  const move = {
    agent_on_it: null,
    done: undo && { label: "Undo", run: undo.run },
    needs_you: null,
    sending: null,
    snoozed: {
      label: "Unsnooze",
      run: () => movesFor(loop).snooze(null),
    },
  }[standing.kind];
  return move ? (
    <ActionButton size="sm" variant="secondary" onClick={() => move.run()}>
      {move.label}
    </ActionButton>
  ) : null;
}
