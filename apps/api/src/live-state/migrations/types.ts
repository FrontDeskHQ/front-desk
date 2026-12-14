import type { ServerDB, SQLStorage } from "@live-state/sync/server";

import type { schema } from "../schema";

export type MigrationDB = ServerDB<typeof schema>;

/**
 * A migration runs inside one transaction by default. One that needs DDL
 * live-state doesn't do (it adds columns but never drops them) opts out with
 * `transactional: false` and gets `rawDB`, the Kysely handle under live-state.
 * `rawDB` isn't bound to a transaction, so only that variant receives it, and
 * such a migration must be idempotent.
 */
export type Migration =
  | {
      name: string;
      transactional?: true;
      up: (opts: { db: MigrationDB }) => Promise<void>;
    }
  | {
      name: string;
      transactional: false;
      up: (opts: {
        db: MigrationDB;
        rawDB: SQLStorage["internalDB"];
      }) => Promise<void>;
    };
