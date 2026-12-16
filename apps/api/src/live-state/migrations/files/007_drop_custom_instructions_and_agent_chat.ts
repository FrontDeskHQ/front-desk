import type { Migration } from "../types";

/**
 * Custom instructions and the in-thread chat are gone (FRO-230). live-state
 * never drops columns or tables, so drop what they stored: the
 * `organization.customInstructions` column and the `agentChat` /
 * `agentChatMessage` tables, each with its live-state `_meta` twin.
 *
 * DDL through the raw handle, outside the runner's transaction. Every drop is
 * guarded (`ifExists`, or an existence check for the column), so a rerun after
 * a partial failure is a no-op. Messages go before chats because of the
 * `agentChatMessage.agentChatId` foreign key.
 */
const TABLES = [
  "agentChatMessage_meta",
  "agentChatMessage",
  "agentChat_meta",
  "agentChat",
];
const ORGANIZATION_TABLES = ["organization", "organization_meta"];
const COLUMN = "customInstructions";

const migration: Migration = {
  name: "007_drop_custom_instructions_and_agent_chat",
  transactional: false,
  up: async ({ rawDB }) => {
    for (const table of TABLES) {
      await rawDB.schema.dropTable(table).ifExists().execute();
    }

    const tables = await rawDB.introspection.getTables();
    for (const table of ORGANIZATION_TABLES) {
      const hasColumn = tables
        .find((t) => t.name === table)
        ?.columns.some((c) => c.name === COLUMN);
      if (hasColumn) {
        await rawDB.schema.alterTable(table).dropColumn(COLUMN).execute();
      }
    }
  },
};

export default migration;
