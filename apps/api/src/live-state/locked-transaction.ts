import { createServerDB } from "@live-state/sync/server";
import type { ServerDB, SQLStorage } from "@live-state/sync/server";

import { schema } from "./schema";
import { storage } from "./storage";

interface RowLock {
  column: string;
  table: "concern" | "loop" | "organization";
  value: string;
}

/**
 * A transaction that holds these rows until it ends, so whoever else changes or
 * locks them waits. Live-State has no locks of its own. Everything the handler
 * reads is read after the locks. Rows can still be added that refer to them.
 */
export const withLockedRows = <T>(
  locks: RowLock[],
  handler: (trx: ServerDB<typeof schema>) => Promise<T>
): Promise<T> =>
  storage.transaction(async ({ trx }) => {
    const { internalDB } = trx as unknown as {
      internalDB: SQLStorage["internalDB"];
    };
    for (const { column, table, value } of locks) {
      await internalDB
        .selectFrom(table)
        .select("id")
        .where(column, "=", value)
        .orderBy("id")
        .forNoKeyUpdate()
        .execute();
    }
    return handler(createServerDB(trx, schema));
  });

/** Holds a loop and its concerns: everything an action can change. */
export const withLockedLoop = <T>(
  loopId: string,
  handler: (trx: ServerDB<typeof schema>) => Promise<T>
): Promise<T> =>
  withLockedRows(
    [
      { column: "id", table: "loop", value: loopId },
      { column: "loopId", table: "concern", value: loopId },
    ],
    handler
  );
