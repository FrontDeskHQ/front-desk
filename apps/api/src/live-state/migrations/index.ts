import { createServerDB } from "@live-state/sync/server";
import type { SQLStorage } from "@live-state/sync/server";

import { schema } from "../schema";
import { migrations } from "./files";

export async function runMigrations(storage: SQLStorage) {
  const db = createServerDB(storage, schema);
  const rawDB = storage.internalDB;
  const appliedRows = await db.migration.where({}).get();
  const applied = new Set(appliedRows.map((m) => m.id));

  for (const m of migrations) {
    if (applied.has(m.name)) {
      continue;
    }
    console.log(`[migrations] running ${m.name}`);
    if (m.transactional === false) {
      await m.up({ db, rawDB });
      await db.migration.insert({ appliedAt: new Date(), id: m.name });
    } else {
      await db.transaction(async ({ trx }) => {
        await m.up({ db: trx, rawDB });
        await trx.migration.insert({ appliedAt: new Date(), id: m.name });
      });
    }
    console.log(`[migrations] applied ${m.name}`);
  }
}
