import { createClient as createFetchClient } from "@live-state/sync/client/fetch";
import type { Router } from "api/router";
import { schema } from "api/schema";

/**
 * Fetch client for database operations
 */
export const fetchClient = createFetchClient<Router>({
  credentials: async () => ({
    "x-discord-bot-key": process.env.DISCORD_BOT_KEY ?? "",
  }),
  schema,
  url: process.env.LIVE_STATE_API_URL ?? "http://localhost:3333/api/ls",
});
