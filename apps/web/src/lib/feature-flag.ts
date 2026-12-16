import { ReflagClient } from "@reflag/browser-sdk";

export const reflagClient = new ReflagClient({
  publishableKey: import.meta.env.VITE_REFLAG_PUB_KEY,
  toolbar: {
    show: false,
  },
});

/** Discord is off for new workspaces; this flag brings it back per workspace. */
export const DISCORD_INTEGRATION_FLAG = "discord-integration";
