import { isLoopReply } from "@workspace/schemas/loops";
import { ActionButton } from "@workspace/ui/components/button";
import { useEffect, useState } from "react";

import { customerName } from "./changes";
import { nameList } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";
import { movesFor } from "./moves";
import type { Standing } from "./standing";

/** The seconds in which a reply can still be stopped. */
export function Sending({
  loop,
  standing: { actionIds, sendAt },
}: {
  loop: FeedLoop;
  standing: Extract<Standing, { kind: "sending" }>;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.ceil((sendAt.getTime() - now) / 1000);
  const names = loop.actions.flatMap(({ change, id }) =>
    actionIds.includes(id) && isLoopReply(change)
      ? [customerName(loop, change.concernId)]
      : []
  );
  const to = nameList([...new Set(names)]);
  return (
    <div className="flex min-h-7 items-center gap-4">
      <p className="min-w-0 flex-1 text-foreground-primary text-sm leading-6">
        {seconds > 0 ? `Sending to ${to} in ${seconds}s.` : `Sending to ${to}…`}
      </p>
      {seconds > 0 && (
        <ActionButton
          size="sm"
          variant="secondary"
          onClick={() => movesFor(loop).cancelSend()}
        >
          Undo
        </ActionButton>
      )}
    </div>
  );
}
