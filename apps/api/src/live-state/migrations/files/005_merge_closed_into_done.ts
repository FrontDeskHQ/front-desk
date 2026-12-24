import type { Migration } from "../types";

/**
 * Merged the Closed thread status into Done (FRO-228). Thread status is gone
 * (see 008), so there is nothing left to merge. The entry stays because a
 * database records which migrations it ran by name.
 */
const migration: Migration = {
  name: "005_merge_closed_into_done",
  up: async () => {},
};

export default migration;
