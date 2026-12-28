import type { LoopAsk } from "@workspace/schemas/loops";

import { useFeedData } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";
import { describeEntry } from "./history";

/** Says that a reply the card asks to send didn't go out before, and why. */
export function StoppedNote({ ask, loop }: { ask: LoopAsk; loop: FeedLoop }) {
  const data = useFeedData();
  const waiting = ask.kind === "send_replies" ? ask.actionIds : [];
  const last = loop.history
    .filter(
      ({ entry }) =>
        entry.type === "send_stopped" && waiting.includes(entry.actionId)
    )
    .toSorted((a, b) => (a.id < b.id ? 1 : -1))[0];
  if (!last) {
    return null;
  }
  const { actor, text } = describeEntry(loop, last.entry, data);
  return (
    <p className="text-foreground-secondary text-sm leading-6">
      {actor} {text}
    </p>
  );
}
