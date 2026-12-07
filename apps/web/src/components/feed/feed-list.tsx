/**
 * The feed: cards grouped by where each loop stands for the current user.
 * Grouping is derived from machine status via `groupFor()`; nothing stores it.
 *
 * Order inside "Needs you": priority, then longest wait first (spec).
 * Other groups: longest wait first.
 */

import { cn } from "@workspace/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { PRIORITY_RANK } from "./card-content";
import { FeedCard } from "./collapsed-card-variants";
import type { CollapsedVariantId } from "./collapsed-card-variants";
import { FEED_GROUPS, groupFor } from "./machine";
import type { CardEvent, CardState, FeedGroupId } from "./machine";
import type { FeedLoop } from "./mock-loops";

export function FeedList({
  loops,
  cards,
  variant,
  selectedId,
  onSelect,
  onEvent,
}: {
  loops: FeedLoop[];
  cards: Record<string, CardState>;
  variant: CollapsedVariantId;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onEvent: (id: string, event: CardEvent) => void;
}) {
  const [folded, setFolded] = useState<Record<FeedGroupId, boolean>>(
    () =>
      Object.fromEntries(
        FEED_GROUPS.map((g) => [g.id, g.foldedByDefault])
      ) as Record<FeedGroupId, boolean>
  );

  const grouped = FEED_GROUPS.map((group) => {
    const items = loops
      .filter((loop) => {
        const card = cards[loop.id];
        return card && groupFor(card.status) === group.id;
      })
      .sort((a, b) =>
        group.id === "needs_you"
          ? PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
            a.waitingSince - b.waitingSince
          : a.waitingSince - b.waitingSince
      );
    return { ...group, items };
  });

  const needsYouCount =
    grouped.find((g) => g.id === "needs_you")?.items.length ?? 0;

  return (
    <div className="flex flex-col gap-6">
      {needsYouCount === 0 && (
        <p className="py-6 text-center text-sm text-foreground-secondary">
          You're all caught up.
        </p>
      )}
      {grouped.map((group) => {
        if (group.items.length === 0) {
          return null;
        }
        const isFolded = folded[group.id];
        return (
          <section key={group.id} className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() =>
                setFolded((f) => ({ ...f, [group.id]: !f[group.id] }))
              }
              className="flex items-center gap-1 self-start text-xs font-medium text-foreground-secondary hover:text-foreground-primary"
            >
              <ChevronRight
                className={cn(
                  "size-3.5 transition-transform",
                  !isFolded && "rotate-90"
                )}
              />
              {group.label}
              <span className="tabular-nums text-foreground-tertiary">
                {group.items.length}
              </span>
            </button>
            {!isFolded &&
              group.items.map((loop) => {
                const card = cards[loop.id];
                if (!card) {
                  return null;
                }
                return (
                  <FeedCard
                    key={loop.id}
                    variant={variant}
                    loop={loop}
                    state={card}
                    selected={selectedId === loop.id}
                    onSelect={() => onSelect(loop.id)}
                    onEvent={(event) => {
                      onSelect(loop.id);
                      onEvent(loop.id, event);
                    }}
                  />
                );
              })}
          </section>
        );
      })}
    </div>
  );
}
