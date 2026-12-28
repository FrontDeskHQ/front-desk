import type { Migration } from "../types";

/**
 * Loops have an owner instead (FRO-243). live-state never drops columns, so drop
 * it here, along with its `_meta` counterpart. Checks before it writes, so a
 * rerun after a partial failure is a no-op.
 */
const migration: Migration = {
  name: "010_drop_thread_assignee",
  transactional: false,
  up: async ({ rawDB }) => {
    const tables = await rawDB.introspection.getTables();
    for (const name of ["thread", "thread_meta"]) {
      const existing = tables.find((table) => table.name === name)?.columns;
      if (existing?.some((column) => column.name === "assignedUserId")) {
        await rawDB.schema
          .alterTable(name)
          .dropColumn("assignedUserId")
          .execute();
      }
    }
  },
};

export default migration;
