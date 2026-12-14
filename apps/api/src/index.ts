import "./env";
import process from "node:process";

import { expressAdapter, server } from "@live-state/sync/server";
import expressWs from "@wll8/express-ws";
import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express from "express";
import type { Express } from "express";

import {
  credentialErrorMessage,
  resolveHttpApiCredential,
  resolveWebSocketApiCredential,
} from "./lib/api-credential";
import { auth } from "./lib/auth";
import { initializeFeatureFlags, reflagClient } from "./lib/feature-flag";
import { liveStateHooks } from "./live-state/hooks";
import { runMigrations } from "./live-state/migrations";
import { router } from "./live-state/router";
import { schema } from "./live-state/schema";
import { storage } from "./live-state/storage";
import { exchangeConnectionToken } from "./routes/connection-token";

const { app } = expressWs(express() as unknown as Express);

const corsOptions = {
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-connector-host-key",
    "x-discord-bot-key",
    "x-public-api-key",
  ],
  credentials: true,
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS", "HEAD"],
  origin: "*",
};

app.use(cors(corsOptions));

// Ensure live-state has synced the schema (creating any new tables/columns)
// before we run data migrations or start the server. The Server constructor
// fires storage.init asynchronously without awaiting it, so we pre-init here
// to guarantee tables exist by the time runMigrations runs.
await (
  storage as unknown as {
    init: (schema: unknown) => Promise<void>;
  }
).init(schema);

const lsServer = server({
  contextProvider: async ({
    transport,
    headers,
    queryParams,
  }: {
    transport: string;
    headers: Record<string, string>;
    queryParams: Record<string, string>;
  }) => {
    if (transport === "WEBSOCKET") {
      let apiCredential;
      try {
        apiCredential = await resolveWebSocketApiCredential(queryParams);
      } catch (error) {
        console.warn(
          "[auth] WebSocket API credential rejected",
          credentialErrorMessage(error)
        );
        throw error;
      }
      if (apiCredential) {
        // TODO(FrontDeskHQ/front-desk#389): Widget key revocation does not
        // invalidate an established Live-State subscription. Add a supported
        // socket/subscription revocation hook with end-to-end coverage instead
        // of replacing methods on the Live-State server instance.
        return apiCredential;
      }

      if (!queryParams.token) return;

      const session = await auth.api.verifyOneTimeToken({
        body: {
          token: queryParams.token,
        },
      });

      if (session?.user) {
        const orgUsers = Object.values(
          await storage.find(schema.organizationUser, {
            where: { userId: session.user.id, enabled: true },
          })
        );
        return { ...session, orgUsers };
      }

      return { ...session };
    }

    let apiCredential;
    try {
      apiCredential = await resolveHttpApiCredential(headers);
    } catch (error) {
      console.warn(
        "[auth] HTTP API credential rejected",
        credentialErrorMessage(error)
      );
      // A bad explicit credential fails the request outright. It must not fall
      // through to a passive cookie session, nor to anonymous public routing.
      throw error;
    }
    if (apiCredential) {
      return apiCredential;
    }

    const headersParse = new Headers(headers);

    const session = await auth.api
      .getSession({
        headers: headersParse,
      })
      .catch(() => null);

    if (session?.user) {
      const orgUsers = Object.values(
        await storage.find(schema.organizationUser, {
          where: { userId: session.user.id, enabled: true },
        })
      );
      return { ...session, orgUsers };
    }

    return session ?? undefined;
  },
  hooks: liveStateHooks,
  router,
  schema,
  storage,
});

app.all("/api/auth/*", toNodeHandler(auth));

app.use(express.json());

app.post("/api/ls/connection-token", exchangeConnectionToken);

expressAdapter(app as unknown as Express, lsServer, {
  basePath: "/api/ls",
});

await initializeFeatureFlags();
console.log("Reflag client initialized");

await runMigrations(storage);

app.listen(process.env.PORT || 3333, () => {
  console.log(`Server running on port ${process.env.PORT || 3333}`);
});

const handleShutdown = () => {
  reflagClient.flush();
  process.exit(0);
};

process.on("SIGTERM", handleShutdown);
process.on("SIGINT", handleShutdown);
