/**
 * DEV CONTROLS for the feed card state machine. Prototype only.
 *
 * - Variant switcher (keys 1-5).
 * - For the selected card: its full state, every event (disabled when the
 *   machine would reject it), and "jump to status" buttons that bypass the
 *   machine via `force()`.
 * - A log of every event sent, accepted or rejected.
 */

import { ActionButton, Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/segmented-control";
import { cn } from "@workspace/ui/lib/utils";

import { COLLAPSED_VARIANTS } from "./collapsed-card-variants";
import type { CollapsedVariantId } from "./collapsed-card-variants";
import { CARD_STATUSES, can, EVENT_SOURCE, EXAMPLE_EVENTS } from "./machine";
import type { CardEvent } from "./machine";
import type { FeedLoop } from "./mock-loops";
import type { FeedStore } from "./use-feed";

const EVENT_PRESETS: { label: string; event: CardEvent }[] = [
  ...Object.values(EXAMPLE_EVENTS).map((event) => ({
    event,
    label:
      event.type === "SNOOZE"
        ? "SNOOZE · tomorrow 9am"
        : event.type === "ASSIGN"
          ? `ASSIGN · ${event.to}`
          : event.type,
  })),
  {
    event: {
      type: "SNOOZE",
      until: { kind: "event", label: "PR #881 merges" },
    },
    label: "SNOOZE · PR #881 merges",
  },
];

const SOURCES = [
  { id: "system", label: "System / Agent" },
  { id: "user", label: "User" },
  { id: "view", label: "View" },
] as const;

export function MachineControls({
  loops,
  store,
  selectedId,
  onSelect,
  variant,
  onVariantChange,
  autoTimers,
  onAutoTimersChange,
}: {
  loops: FeedLoop[];
  store: FeedStore;
  selectedId: string | null;
  onSelect: (id: string) => void;
  variant: CollapsedVariantId;
  onVariantChange: (v: CollapsedVariantId) => void;
  autoTimers: boolean;
  onAutoTimersChange: (v: boolean) => void;
}) {
  const selected = selectedId ? store.cards[selectedId] : undefined;
  const handleReset = store.reset;
  const selectedLoop = loops.find((l) => l.id === selectedId);

  return (
    <aside className="flex h-full w-80 shrink-0 flex-col gap-5 overflow-y-auto border-l bg-background-tertiary p-4 text-sm">
      <div className="flex items-center justify-between">
        <span className="text-foreground-primary">State machine</span>
        <Button size="sm" variant="ghost" onClick={handleReset}>
          Reset
        </Button>
      </div>

      <Section title="Collapsed variant (keys 1-5)">
        <SegmentedControl
          size="sm"
          value={variant}
          onValueChange={(v) => onVariantChange(v as CollapsedVariantId)}
          className="w-full"
        >
          {COLLAPSED_VARIANTS.map((v, i) => (
            <SegmentedControlItem key={v.id} value={v.id} className="flex-1">
              {i + 1}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <p className="text-xs text-foreground-secondary">
          {COLLAPSED_VARIANTS.find((v) => v.id === variant)?.label}:{" "}
          {COLLAPSED_VARIANTS.find((v) => v.id === variant)?.hint}
        </p>
        <label
          htmlFor="feed-auto-timers"
          className="flex items-center gap-2 text-xs text-foreground-secondary"
        >
          <Checkbox
            id="feed-auto-timers"
            checked={autoTimers}
            onCheckedChange={(checked) => onAutoTimersChange(checked === true)}
          />
          Commit sends after the 5s undo window
        </label>
      </Section>

      <Section title="Card">
        <select
          className="h-7 w-full rounded-md border bg-background-secondary px-2 text-sm"
          value={selectedId ?? ""}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value="" disabled>
            Click a card or pick one
          </option>
          {loops.map((l) => (
            <option key={l.id} value={l.id}>
              {l.id} · {store.cards[l.id]?.status}
            </option>
          ))}
        </select>
      </Section>

      {selected && selectedLoop ? (
        <>
          <Section title="Current state">
            <pre className="overflow-x-auto rounded-md border bg-background-secondary p-2 font-mono text-xs leading-relaxed text-foreground-secondary">
              {JSON.stringify(selected, null, 2)}
            </pre>
          </Section>

          {SOURCES.map((source) => (
            <Section key={source.id} title={`Events · ${source.label}`}>
              <div className="flex flex-wrap gap-1">
                {EVENT_PRESETS.filter(
                  (p) => EVENT_SOURCE[p.event.type] === source.id
                ).map((preset) => {
                  const allowed = can(selected, preset.event);
                  return (
                    <ActionButton
                      key={preset.label}
                      size="sm"
                      variant="outline"
                      disabled={!allowed}
                      onClick={() =>
                        selectedId && store.send(selectedId, preset.event)
                      }
                      className="font-mono text-xs"
                    >
                      {preset.label}
                    </ActionButton>
                  );
                })}
              </div>
            </Section>
          ))}

          <Section title="Jump to status (bypasses the machine)">
            <div className="flex flex-wrap gap-1">
              {CARD_STATUSES.map((status) => (
                <ActionButton
                  key={status}
                  size="sm"
                  variant={selected.status === status ? "secondary" : "ghost"}
                  onClick={() => selectedId && store.force(selectedId, status)}
                  className="font-mono text-xs"
                >
                  {status}
                </ActionButton>
              ))}
            </div>
          </Section>
        </>
      ) : (
        <p className="text-xs text-foreground-secondary">
          Click a card to drive its state.
        </p>
      )}

      <Section title="Event log">
        {store.log.length === 0 ? (
          <p className="text-xs text-foreground-secondary">No events yet.</p>
        ) : (
          <ol className="flex flex-col gap-0.5 font-mono text-xs">
            {store.log.map((entry) => (
              <li
                key={entry.id}
                className={cn(
                  "truncate",
                  entry.accepted
                    ? "text-foreground-secondary"
                    : "text-foreground-tertiary line-through"
                )}
                title={`${entry.cardId} ${entry.event} ${entry.from ?? ""} → ${entry.to ?? "rejected"}`}
              >
                {entry.cardId.replace("loop-", "")} {entry.event}{" "}
                {entry.from && `${entry.from} → ${entry.to ?? "✕"}`}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </aside>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs text-foreground-secondary">{title}</h3>
      {children}
    </section>
  );
}
