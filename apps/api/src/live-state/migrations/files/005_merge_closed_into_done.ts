import { STATUS_DONE } from "@workspace/schemas/signals";

import type { Migration } from "../types";

/** The retired Closed value (FRO-228). */
const LEGACY_STATUS_CLOSED = 3;

/**
 * Resolved and Closed merged into a single Done status (ADR 0025). Resolved
 * already had Done's value, so only Closed rows move. Both were in the
 * upstream-syncing set, so a linked issue was already finished when the thread
 * closed and nothing needs to be synced again.
 */
const migration: Migration = {
  name: "005_merge_closed_into_done",
  up: async ({ db }) => {
    const closed = await db.thread
      .where({ status: LEGACY_STATUS_CLOSED })
      .get();

    for (const thread of closed) {
      await db.thread.update(thread.id, { status: STATUS_DONE });
    }
  },
};

export default migration;
