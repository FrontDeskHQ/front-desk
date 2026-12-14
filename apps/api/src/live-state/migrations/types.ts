import type { ServerDB, SQLStorage } from "@live-state/sync/server";

import type { schema } from "../schema";

export type MigrationDB = ServerDB<typeof schema>;

export interface Migration {
  name: string;
  transactional?: boolean;
  /**
   * `rawDB` is the Kysely handle under live-state, for DDL that live-state
   * doesn't do (it adds columns but never drops them). It is not bound to the
   * migration's transaction, so a migration that uses it should set
   * `transactional: false` and be idempotent.
   */
  up: (opts: {
    db: MigrationDB;
    rawDB: SQLStorage["internalDB"];
  }) => Promise<void>;
}
