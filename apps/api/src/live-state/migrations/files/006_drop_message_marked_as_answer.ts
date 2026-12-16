import type { Migration } from "../types";

const COLUMN = "markedAsAnswer";

/**
 * Mark-as-answer is gone (FRO-229), so `message.markedAsAnswer` has no reader
 * or writer. live-state never drops columns, so drop it here, along with the
 * per-field column live-state keeps for it in `message_meta`.
 *
 * DDL through the raw handle, outside the runner's transaction. Each drop is
 * guarded by an existence check, so a rerun after a partial failure is a no-op.
 */
const migration: Migration = {
  name: "006_drop_message_marked_as_answer",
  transactional: false,
  up: async ({ rawDB }) => {
    const tables = await rawDB.introspection.getTables();
    for (const table of ["message", "message_meta"]) {
      const hasColumn = tables
        .find((t) => t.name === table)
        ?.columns.some((c) => c.name === COLUMN);
      if (hasColumn) {
        await rawDB.schema.alterTable(table).dropColumn(COLUMN).execute();
      }
    }
  },
};

export default migration;
