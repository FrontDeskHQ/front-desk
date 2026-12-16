import { STATUS_DONE } from "@workspace/schemas/signals";

import type { Migration } from "../types";

/** The retired Closed value (FRO-228). */
const LEGACY_STATUS_CLOSED = 3;
const BATCH_SIZE = 500;

/**
 * Resolved and Closed merged into a single Done status (ADR 0025). Resolved
 * already had Done's value, so only Closed rows move. Both were in the
 * upstream-syncing set, so a linked issue was already finished when the thread
 * closed and nothing needs to be synced again.
 *
 * Batched and non-transactional, like 004. Each pass re-queries by status, so
 * a run interrupted halfway picks up where it stopped.
 */
const migration: Migration = {
  name: "005_merge_closed_into_done",
  transactional: false,
  up: async ({ db }) => {
    while (true) {
      const batch = await db.thread
        .where({ status: LEGACY_STATUS_CLOSED })
        .limit(BATCH_SIZE)
        .get();
      if (batch.length === 0) {
        return;
      }
      for (const thread of batch) {
        await db.thread.update(thread.id, { status: STATUS_DONE });
      }
    }
  },
};

export default migration;
