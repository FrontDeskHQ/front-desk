import type { Migration } from "../types";

/**
 * Labels and priority belong to loops (FRO-282). What threads held is deleted,
 * not copied: the Agent judges each loop itself. live-state never drops columns
 * or tables, so drop them here, along with its `_meta` counterparts.
 *
 * DDL through the raw handle, outside the runner's transaction. Every step
 * checks before it writes, so a rerun after a partial failure is a no-op.
 */
const migration: Migration = {
  name: "009_drop_thread_labels_and_priority",
  transactional: false,
  up: async ({ rawDB }) => {
    for (const name of ["threadLabel_meta", "threadLabel"]) {
      await rawDB.schema.dropTable(name).ifExists().execute();
    }

    const tables = await rawDB.introspection.getTables();
    for (const name of ["thread", "thread_meta"]) {
      const existing = tables.find((table) => table.name === name)?.columns;
      if (existing?.some((column) => column.name === "priority")) {
        await rawDB.schema.alterTable(name).dropColumn("priority").execute();
      }
    }
  },
};

export default migration;
