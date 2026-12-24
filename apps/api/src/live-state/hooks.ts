import { defineHooks } from "@live-state/sync/server";

import { enqueueThreadRun } from "../lib/queue";
import type { schema } from "./schema";

export const liveStateHooks = defineHooks<typeof schema>({
  message: {
    afterInsert: ({ value }) => {
      // Every message causes a thread run, whoever wrote it. An import stores a
      // whole thread and queues its one run itself.
      if (value.isBackfill) {
        return;
      }
      enqueueThreadRun(value.threadId).catch((error) => {
        console.error(
          `Failed to queue a run for message ${value.id} on thread ${value.threadId}`,
          error
        );
      });
    },
  },
});
