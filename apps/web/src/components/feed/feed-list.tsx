/**
 * The feed: cards grouped by where each loop stands for the current user.
 * Grouping is derived from machine status via `groupFor()`; nothing stores it.
 *
 * Layout follows the signals page: greeting, a count sentence, then the cards
 * that need you. The other groups sit below, quieter, and fold.
 *
 * Order inside "Needs you": priority, then longest wait first (spec).
 * Other groups: longest wait first.
 */

import { cn } from "@workspace/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";

import { CaughtUpEmpty } from "~/components/signals/empty-states";
import { Greeting } from "~/components/signals/greeting";

import { PRIORITY_RANK } from "./card-content";
import { FeedCard, VARIANT_STACK } from "./collapsed-card-variants";
import type {
  Arrangement,
  CollapsedVariantId,
} from "./collapsed-card-variants";
import { FEED_GROUPS, groupFor } from "./machine";
import type { CardEvent, CardState, FeedGroupId } from "./machine";
import type { FeedLoop } from "./mock-loops";

// Same motion as the signals list.
const EASE_OUT_CUBIC = [0.215, 0.61, 0.355, 1] as const;
const EASE_IN_OUT_CUBIC = [0.645, 0.045, 0.355, 1] as const;
const ENTER_S = 0.2;

const ARRANGEMENT_CLASS: Record<Arrangement, string> = {
  divided: "divide-y",
  spaced: "gap-8",
  stack: "gap-3",
};
const EXIT_S = 0.16;

interface Props {
  loops: FeedLoop[];
  cards: Record<string, CardState>;
  variant: CollapsedVariantId;
  userName: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onEvent: (id: string, event: CardEvent) => void;
}

export function FeedList(props: Props) {
  const { loops, cards } = props;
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

  const [needsYou, ...rest] = grouped;
  const count = needsYou?.items.length ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {count > 0 ? (
        <div className="flex flex-col gap-3">
          <Greeting userName={props.userName} />
          <div className="px-1 text-lg text-foreground-primary">
            {count === 1
              ? "Here's 1 thing that needs you"
              : `Here are ${count} things that need you`}
          </div>
        </div>
      ) : (
        <CaughtUpEmpty />
      )}
      {needsYou && (
        <CardStack
          {...props}
          items={needsYou.items}
          arrangement={VARIANT_STACK[props.variant]}
        />
      )}

      <div className="mt-6 flex flex-col gap-4">
        {rest.map((group) => {
          if (group.items.length === 0) {
            return null;
          }
          const isFolded = folded[group.id];
          return (
            <section key={group.id} className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() =>
                  setFolded((f) => ({ ...f, [group.id]: !f[group.id] }))
                }
                className="flex items-center gap-1.5 self-start px-1 text-sm text-foreground-secondary hover:text-foreground-primary"
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 transition-transform",
                    !isFolded && "rotate-90"
                  )}
                />
                {group.label}
                <span className="tabular-nums">{group.items.length}</span>
              </button>
              {!isFolded && (
                <CardStack
                  {...props}
                  items={group.items}
                  arrangement="divided"
                />
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function CardStack({
  items,
  cards,
  variant,
  selectedId,
  onSelect,
  onEvent,
  arrangement,
}: Props & { items: FeedLoop[]; arrangement: Arrangement }) {
  const reduce = useReducedMotion();
  const enter = reduce
    ? { duration: 0 }
    : { duration: ENTER_S, ease: EASE_OUT_CUBIC };
  const exit = reduce
    ? { duration: 0 }
    : { duration: EXIT_S, ease: EASE_OUT_CUBIC };
  const layout = reduce
    ? { duration: 0 }
    : { duration: ENTER_S, ease: EASE_IN_OUT_CUBIC };

  return (
    <div className={cn("flex flex-col", ARRANGEMENT_CLASS[arrangement])}>
      <AnimatePresence initial={false} mode="popLayout">
        {items.map((loop) => {
          const card = cards[loop.id];
          if (!card) {
            return null;
          }
          return (
            <motion.div
              key={loop.id}
              layout={reduce ? false : "position"}
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, transition: exit, y: -6 }}
              transition={{ ...enter, layout }}
              style={{ transformOrigin: "top center" }}
            >
              <FeedCard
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
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
