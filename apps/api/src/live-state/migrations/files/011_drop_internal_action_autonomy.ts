import type { OrganizationSettings } from "@workspace/schemas/organization";

import type { Migration } from "../types";

/**
 * The Agent no longer asks before it changes a loop itself, so those settings
 * are gone. Settings that hold an unknown action don't parse, and the workspace
 * would fall back to the defaults for all of them.
 */
const RETIRED_ACTIONS = [
  "apply_label",
  "link_issue",
  "link_pr",
  "set_priority",
  "set_resolution",
  "set_title",
];

const migration: Migration = {
  name: "011_drop_internal_action_autonomy",
  up: async ({ db }) => {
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
  },
};

export default migration;
