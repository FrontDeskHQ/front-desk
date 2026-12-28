import { toast } from "sonner";

import { mutate } from "~/lib/live-state";

import type { FeedAction, FeedLoop } from "./feed-loop";
import type { toSend } from "./replies";

/** Tells the reader when something didn't happen. */
const attempt = async (
  what: string,
  move: () => Promise<unknown>
): Promise<boolean> => {
  try {
    await move();
    return true;
  } catch (error) {
    toast.error(`Couldn't ${what}`, {
      description: error instanceof Error ? error.message : undefined,
    });
    return false;
  }
};

/** Everything the reader can do on a loop from the feed. */
export const movesFor = ({ id: loopId }: Pick<FeedLoop, "id">) => ({
  accept: ({ id: actionId, updatedAt }: FeedAction) =>
    attempt("do that", async () => {
      const { reason, status } = await mutate.loopAction.accept({
        actionId,
        updatedAt,
      });
      // Approved, but by now it isn't safe to do.
      if (status !== "executed") {
        throw new Error(reason);
      }
    }),
  assign: (ownerUserId: string) =>
    attempt("assign it", () => mutate.loop.assign({ loopId, ownerUserId })),
  cancelSend: () =>
    attempt("stop the reply", () => mutate.loop.cancelSend({ loopId })),
  markNotNeeded: () =>
    attempt("mark it as not needed", () =>
      mutate.loop.markNotNeeded({ loopId })
    ),
  reject: ({ id: actionId, updatedAt }: FeedAction) =>
    attempt("turn that down", () =>
      mutate.loopAction.reject({ actionId, updatedAt })
    ),
  saveDraft: (actionId: string, text: string) =>
    attempt("save the draft", () =>
      mutate.loopAction.saveDraft({ actionId, text })
    ),
  send: (replies: ReturnType<typeof toSend>[]) =>
    attempt("send the reply", () => mutate.loop.send({ loopId, replies })),
  snooze: (until: Date | null) =>
    attempt(until ? "snooze it" : "end the snooze", () =>
      mutate.loop.snooze({ loopId, until })
    ),
  undo: (entryId: string) =>
    attempt("undo that", () => mutate.loop.undo({ entryId, loopId })),
});
export type Moves = ReturnType<typeof movesFor>;
