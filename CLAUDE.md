# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
# Install dependencies
bun install

# Start all services in development mode (web, api, worker, loop-engine, integrations)
bun dev

# Start local infrastructure (Postgres, Redis, Qdrant)
docker compose up -d

# Build all packages
bun run build

# Type check all packages
bun run typecheck

# Lint all packages
bun run lint
```

### Per-App Commands

```bash
# API (apps/api)
bun run --filter api dev          # Dev mode with hot reload
bun run --filter api build        # Build with tsdown
bun run --filter api lint:fix     # Fix linting issues

# Web (apps/web)
bun run --filter web dev          # Dev mode (Vite)
bun run --filter web build        # Build for production
bun run --filter web deploy       # Deploy to Cloudflare

# Worker (apps/worker)
bun run --filter worker dev       # Dev mode with hot reload
bun run --filter worker start     # Run worker process

# Loop engine (apps/loop-engine)
bun run --filter loop-engine dev    # Dev mode with hot reload
bun run --filter loop-engine start  # Run the engine

# Connector apps (discord, slack, github) — live under connectors/
bun run --filter discord dev
bun run --filter slack dev
bun run --filter github dev
```

### Testing

```bash
# Run the loop engine's evals: concerns, search, placement, the whole thread pipeline, loop snapshots, proposed actions, next steps and cards.
# They call real models. Run them after changing a prompt, a model or the search.
cd apps/loop-engine && bunx evalite run
```

## Architecture Overview

FrontDesk is a monorepo customer support platform using Turborepo + Bun workspaces.

### Core Data Flow

```
User/Integration → API (Live-State) → PostgreSQL
                                    ↓
                              Redis (BullMQ)
                                    ↓
                        Loop engine (thread pipeline)
                                    ↓
                  Concerns and loops → API → WebSocket → UI
                                    ↓
                         Loop events → Redis (BullMQ)
                                    ↓
                         Loop engine (loop pipeline)
```

### Apps

- **api** (`apps/api`): Express server with Live-State real-time sync. Entry: `src/index.ts`
- **web** (`apps/web`): TanStack Start frontend with file-based routing. Entry: `src/router.tsx`
- **worker** (`apps/worker`): BullMQ job processor that crawls documentation and indexes pull requests and issues in Qdrant. Entry: `src/worker.ts`
- **loop-engine** (`apps/loop-engine`): Runs the Agent's pipelines (ADR 0027). The thread pipeline works out concerns, recorded in `threadRun`. What it changes leaves `loopEvent` rows, which trigger loop pipeline runs, recorded in `loopRun`. A loop run records a snapshot, what the Agent believes about the loop, and proposes actions from it (`loopAction`): changes to the loop, and replies that the docs answer. When the API saves the run, it drops the ones that fail an action gate and executes the ones the Agent may do by itself; the others wait for a person. When something waits, the engine then writes the loop's card, the words the feed shows next to the question. Entry: `src/index.ts`
- **discord/slack/github** (`connectors/*`): Integration bots that sync external messages to FrontDesk threads

### Packages

- **@workspace/ui**: shadcn/ui components, Tiptap editor, TailwindCSS v4
- **@workspace/schemas**: Shared Zod schemas for integrations
- **@workspace/emails**: Resend email templates
- **@workspace/utils**: Shared utilities including Tiptap markdown conversion

### Key Files

- `apps/api/src/live-state/schema.ts` - Database schema (organization, thread, message, loop, concern, etc.)
- `apps/api/src/live-state/router.ts` - API routes and mutations
- `apps/api/src/lib/auth.ts` - Better-Auth configuration
- `apps/api/src/lib/queue.ts` - BullMQ job enqueuing
- `apps/web/src/lib/live-state.ts` - WebSocket client setup
- `apps/loop-engine/src/thread-pipeline/` - Works out a thread's concerns and places them in loops
- `apps/loop-engine/src/loop-pipeline/` - Works out where a loop stands (its snapshot) when something happens on it, and proposes actions. The API executes them
- `apps/api/src/lib/loop-runs.ts` - Records loop events, and starts and finishes loop runs
- `apps/api/src/lib/loop-actions.ts` - Executes actions on loops: action gates, autonomy, and people accepting or rejecting them
- `apps/api/src/lib/loop-replies.ts` - Sends replies people wrote or approved, after a few seconds to undo
- `apps/api/src/lib/loop-interventions.ts` - What people do on a loop directly: assign, snooze, not needed, undo
- `apps/api/src/lib/loop-history.ts` - Records what happened on a loop, for the feed
- `packages/schemas/src/loops.ts` - Loop and concern states, and the rules for when a loop or a thread is open

### Real-Time Sync (Live-State)

The API exports its router and schema types that are consumed by other apps:

```typescript
// In web/worker apps
import type { Router } from "api/router";
import { schema } from "api/schema";
```

Live-State provides:

- WebSocket sync between API and clients
- One-time token authentication (via Better-Auth plugin)
- Reactive queries with local IndexedDB storage

### Thread status

A thread is **open** or **closed**, computed from its loops and never stored: it is open while any loop it has a concern in is unresolved or has an owed concern. Nothing sets it directly.

### Multi-Tenancy

Organizations are private workspaces. Organization-scoped operations authorize the current workspace member and filter by `organizationId`.

### Authentication Tiers

- **User sessions**: Better-Auth with email/password or Google OAuth
- **Public API keys**: Keypal-managed keys for external API access
- **Internal bot keys**: Discord/Slack bot authentication headers

## Code Style

- Biome for linting and formatting (double quotes, space indentation)
- TypeScript strict mode
- Zod for runtime validation
- Conventional Commits for git messages

## Environment Setup

Copy `apps/api/.env.local.example` to `apps/api/.env.local` and configure:

- `DATABASE_URL` - PostgreSQL connection
- `REDIS_URL` - Redis connection
- `QDRANT_URL` - Vector database (documentation, pull requests, issues, concerns)
- `GOOGLE_GENERATIVE_AI_API_KEY` - Gemini API for embeddings
- Auth provider credentials (Google OAuth, etc.)

The loop engine has its own file: copy `apps/loop-engine/.env.local.example` to `apps/loop-engine/.env.local` and set `DISCORD_BOT_KEY` to the same value as in the API and `RESPAN_API_KEY` to the key for the LLM gateway.

## Agent skills

### Issue tracker

Issues live in Linear (team `FRO`); skills interact via the Linear MCP server. See `docs/agents/issue-tracker.md`.

### Triage labels

Canonical names used as-is (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.
