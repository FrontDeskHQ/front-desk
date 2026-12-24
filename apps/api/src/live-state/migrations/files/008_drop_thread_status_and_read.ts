import type { OrganizationSettings } from "@workspace/schemas/organization";

import type { Migration } from "../types";

/**
 * Threads no longer store a status or a thread read (FRO-237): whether a thread
 * is open comes from its loops, and the thread pipeline replaced the read.
 * live-state never drops columns, so drop them here, along with the per-field
 * columns live-state keeps in `thread_meta`.
 *
 * The two Agent actions that wrote a status went with it. Their autonomy
 * settings must go too, because settings holding an unknown action don't parse.
 *
 * DDL through the raw handle, outside the runner's transaction. Every step
 * checks before it writes, so a rerun after a partial failure is a no-op.
 */
const TABLES = ["thread", "thread_meta"];
const COLUMNS = ["status", "agentRead", "inlineSuggestions", "hints"];
const RETIRED_ACTIONS = ["set_status", "mark_duplicate"];

const migration: Migration = {
  name: "008_drop_thread_status_and_read",
  transactional: false,
  up: async ({ db, rawDB }) => {
    for (const org of await db.organization.where({}).get()) {
      const autonomy: Record<string, unknown> =
        org.settings?.actionAutonomy ?? {};
      if (!RETIRED_ACTIONS.some((action) => action in autonomy)) {
        continue;
      }
      const actionAutonomy = Object.fromEntries(
        Object.entries(autonomy).filter(
          ([action]) => !RETIRED_ACTIONS.includes(action)
        )
      );
      await db.organization.update(org.id, {
        settings: { ...org.settings, actionAutonomy } as OrganizationSettings,
      });
    }

    const tables = await rawDB.introspection.getTables();
    for (const name of TABLES) {
      const existing = tables.find((table) => table.name === name)?.columns;
      for (const column of COLUMNS) {
        if (existing?.some((c) => c.name === column)) {
          await rawDB.schema.alterTable(name).dropColumn(column).execute();
        }
      }
    }
  },
};

export default migration;
