import type { Migration } from "../types";

/**
 * Retired. It copied each org's `subscription.plan` / `status` into
 * `organization.settings` for plan gating; plans are gone (FRO-233), so there
 * is nothing to copy. Kept under its name so the applied-migrations ledger
 * stays stable.
 */
const migration: Migration = {
  name: "003_backfill_subscription_plan_to_settings",
  up: async () => {},
};

export default migration;
