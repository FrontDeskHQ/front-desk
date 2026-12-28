/**
 * The feed: loops grouped by where each stands for the reader (standing.ts).
 *
 * Layout: greeting, a count sentence, then the cards that need you. The other
 * groups sit below, quieter, and fold.
 */

import { cn } from "@workspace/ui/lib/utils";
import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

import { CaughtUpEmpty } from "~/components/feed/empty-state";
import { Greeting } from "~/components/feed/greeting";

import { FeedCard } from "./feed-card";
import { useFeedData } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";
import { FEED_GROUPS, groupLoops } from "./standing";
import type { FeedGroupId, FeedItem } from "./standing";

const EASE_OUT_CUBIC = [0.215, 0.61, 0.355, 1] as const;
const EASE_IN_OUT_CUBIC = [0.645, 0.045, 0.355, 1] as const;
const ENTER_S = 0.2;
const EXIT_S = 0.16;

const TICK_MS = 15_000;

/** Snoozes end and "2h ago" ages while nothing in the data changes. */
const useNow = (): Date => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // Data can be newer than the last tick.
  return new Date(Math.max(now.getTime(), Date.now()));
};

export function FeedList({
  loops,
  userName,
}: {
  loops: readonly FeedLoop[];
  userName: string;
}) {
  const now = useNow();
  const { userId } = useFeedData();
  // One card is expanded at a time.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<FeedGroupId>>(
    () =>
      new Set(FEED_GROUPS.flatMap(({ id, isFolded }) => (isFolded ? [id] : [])))
  );
  const groups = groupLoops(loops, { now, userId });
  const stack = (items: FeedItem[]) => (
    <CardStack
      expandedId={expandedId}
      items={items}
      onExpandedChange={setExpandedId}
    />
  );
  const toggle = (id: FeedGroupId) => {
    const next = new Set(folded);
    if (!next.delete(id)) {
      next.add(id);
    }
    setFolded(next);
  };

  const count = groups.needs_you.length;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {count > 0 ? (
        <div className="flex flex-col gap-3">
          <Greeting userName={userName} />
          <div className="px-1 text-lg text-foreground-primary">
            {count === 1
              ? "Here's 1 thing that needs you"
              : `Here are ${count} things that need you`}
          </div>
        </div>
      ) : (
        <CaughtUpEmpty />
      )}
      {stack(groups.needs_you)}

      <div className="mt-6 flex flex-col gap-4">
        {FEED_GROUPS.filter(
          ({ id }) => id !== "needs_you" && groups[id].length > 0
        ).map(({ id, label }) => (
          <section key={id} className="flex flex-col gap-2">
            <button
              type="button"
              aria-expanded={!folded.has(id)}
              onClick={() => toggle(id)}
              className="flex items-center gap-1.5 self-start px-1 text-foreground-secondary text-sm hover:text-foreground-primary"
            >
              <ChevronRight
                className={cn(
                  "size-3.5 transition-transform",
                  !folded.has(id) && "rotate-90"
                )}
              />
              {label}
              <span className="tabular-nums">{groups[id].length}</span>
            </button>
            {!folded.has(id) && stack(groups[id])}
          </section>
        ))}
      </div>
    </div>
  );
}

function CardStack({
  expandedId,
  items,
  onExpandedChange,
}: {
  expandedId: string | null;
  items: FeedItem[];
  onExpandedChange: (loopId: string | null) => void;
}) {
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
    <div className="flex flex-col">
      <AnimatePresence initial={false} mode="popLayout">
        {items.map((item, i) => {
          const { id } = item.loop;
          // An expanded card is framed, so no divider touches it. Same for a
          // hovered row (its own divider, and the next row's via `*:hover+&`).
          const previous = items[i - 1];
          const divider =
            previous && expandedId !== id && expandedId !== previous.loop.id;
          return (
            <motion.div
              key={id}
              layout={reduce ? false : "position"}
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, transition: exit, y: -6 }}
              transition={{ ...enter, layout }}
              style={{ transformOrigin: "top center" }}
              className={cn(
                "border-t hover:border-transparent [*:hover+&]:border-transparent",
                !divider && "border-transparent"
              )}
            >
              <FeedCard
                {...item}
                isExpanded={expandedId === id}
                onExpandedChange={(isExpanded) =>
                  onExpandedChange(isExpanded ? id : null)
                }
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
