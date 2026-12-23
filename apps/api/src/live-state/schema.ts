import {
  boolean,
  createRelations,
  createSchema,
  enumType,
  id,
  json,
  number,
  object,
  reference,
  string,
  timestamp as liveTimestamp,
} from "@live-state/sync";
import type { SupportChannel } from "@workspace/schemas/early-access";
import type { ThreadImportStatus } from "@workspace/schemas/integration/shared";
import {
  concernStateSchema,
  loopBlockerSchema,
  loopResolutionSchema,
} from "@workspace/schemas/loop";
import type {
  HistoryActor,
  HistoryPayload,
  LoopSnooze,
} from "@workspace/schemas/loop";
import type { OrganizationSettings } from "@workspace/schemas/organization";
import type {
  Hints,
  InlineSuggestion,
  ThreadRead,
} from "@workspace/schemas/signals";
import { parseLiveTimestamp } from "@workspace/utils/format";

function timestamp(): ReturnType<typeof liveTimestamp> {
  const field = liveTimestamp();
  (field as { convertFunc?: (value: unknown) => unknown }).convertFunc = (
    value
  ) => (typeof value === "string" ? parseLiveTimestamp(value) : value);
  return field;
}

const organization = object("organization", {
  createdAt: timestamp(),
  id: id(),
  logoUrl: string().nullable(),
  name: string(),
  settings: json<OrganizationSettings>().nullable(),
  shortIdCounter: number().default(0),
  slug: string().unique().index(),
  socials: string().nullable(),
});

const organizationUser = object("organizationUser", {
  enabled: boolean().default(true),
  id: id(),
  organizationId: reference("organization.id"),
  role: string().default("user"),
  userId: reference("user.id"),
});

const thread = object("thread", {
  id: id(),
  organizationId: reference("organization.id"),
  name: string(),
  authorId: reference("author.id"),
  createdAt: timestamp(),
  deletedAt: timestamp().nullable(),
  // Link to a mirrored externalEntity by its externalKey (`provider:owner/repo#number`).
  externalIssueId: string().nullable(),
  externalPrId: string().nullable(),
  status: number().default(0),
  priority: number().default(0),
  assignedUserId: reference("user.id").nullable(),
  externalId: string().nullable(),
  externalOrigin: string().nullable(),
  externalMetadataStr: string().nullable(),
  shortId: number().nullable(),
  // Set when "Import threads" created this thread from provider history. The
  // count of these per organization is the used import allowance.
  importedAt: timestamp().nullable().index(),
  agentRead: json<ThreadRead | null>().nullable(),
  inlineSuggestions: json<InlineSuggestion[]>().default([]),
  hints: json<Hints>().default({}),
});

const message = object("message", {
  authorId: reference("author.id"),
  content: string(),
  createdAt: timestamp(),
  externalMessageId: string().nullable(),
  id: id(),
  isBackfill: boolean().default(false),
  origin: string().nullable(),
  threadId: reference("thread.id"),
});

const author = object("author", {
  id: id(),
  // Hash of the organization and external metaId pair for conflict-safe
  // find-or-create operations. Nullable for legacy and human-authored rows.
  identityKey: string().unique().index().nullable().default(null),
  name: string(),
  // TODO make this required after migration
  organizationId: reference("organization.id").nullable(),
  /**
   * This is used to identify the author in the external system.
   * For example, in Discord, this is the user ID.
   */
  metaId: string().nullable(),
  userId: reference("user.id").nullable(),
});

const user = object("user", {
  createdAt: timestamp(),
  email: string(),
  emailVerified: boolean().default(false),
  id: id(),
  image: string().nullable(),
  name: string(),
  updatedAt: timestamp(),
});

const invite = object("invite", {
  active: boolean().default(true),
  createdAt: timestamp(),
  creatorId: reference("user.id"),
  email: string(),
  expiresAt: timestamp(),
  id: id(),
  organizationId: reference("organization.id"),
});

const integration = object("integration", {
  id: id(),
  organizationId: reference("organization.id"),
  type: string(),
  enabled: boolean().default(false),
  createdAt: timestamp(),
  updatedAt: timestamp(),
  // TODO make this a JSON object when live-state supports it
  configStr: string().nullable(),
});

/**
 * One "Import threads" run. The API creates it when the run is queued; the
 * connector running the import owns `status` from then on.
 */
const threadImportRun = object("threadImportRun", {
  /** Snapshot of the channels chosen for this run, for display. `id` is the
   * integration's channel key (Slack channel id, Discord channel name). */
  channels: json<{ id: string; name: string }[]>(),
  createdAt: timestamp(),
  id: id(),
  integrationId: reference("integration.id").index(),
  organizationId: reference("organization.id").index(),
  status: json<ThreadImportStatus>(),
  updatedAt: timestamp(),
});

// Encrypted connector authorization. Server-only: no route or organization
// relation exposes these rows to Live-State clients.
const integrationCredential = object("integrationCredential", {
  createdAt: timestamp(),
  encryptedPayload: string().nullable(),
  id: id(),
  integrationId: reference("integration.id").unique().index(),
  keyId: string(),
  organizationId: reference("organization.id"),
  revokedAt: timestamp().nullable(),
  updatedAt: timestamp(),
  version: number().default(1),
});

// Short-lived OAuth state. Server-only: no route or organization relation
// exposes these rows to Live-State clients.
const integrationOAuthState = object("integrationOAuthState", {
  consumedAt: timestamp().nullable(),
  createdAt: timestamp(),
  expiresAt: timestamp(),
  id: id(),
  integrationId: reference("integration.id").unique().index(),
  organizationId: reference("organization.id"),
  stateHash: string(),
});

const update = object("update", {
  id: id(),
  threadId: reference("thread.id"),
  userId: reference("user.id").nullable(),
  type: string(),
  createdAt: timestamp(),
  // TODO make this a JSON object when live-state supports it
  metadataStr: string().nullable(),
  replicatedStr: string().nullable(),
});

const label = object("label", {
  color: string(),
  createdAt: timestamp(),
  enabled: boolean().default(true),
  id: id(),
  name: string(),
  organizationId: reference("organization.id"),
  updatedAt: timestamp(),
});

const threadLabel = object("threadLabel", {
  enabled: boolean().default(true),
  id: id(),
  labelId: reference("label.id"),
  threadId: reference("thread.id"),
});

// TODO(live-state): composite index (organizationId, appliedAt desc) when supported.
// Until then, single-column indexes plus query-side orderBy("appliedAt","desc").
const autonomousAction = object("autonomousAction", {
  appliedAt: timestamp().index(),
  entityId: string(),
  id: id(),
  metadataStr: string().nullable(),
  organizationId: reference("organization.id").index(),
  signalType: string(),
  undoneAt: timestamp().nullable(),
});

const onboarding = object("onboarding", {
  createdAt: timestamp(),
  id: id(),
  organizationId: reference("organization.id"),
  status: string().default("incomplete"), // "incomplete" | "completed" | "skipped"
  stepsStr: string().default("{}"), // JSON: { "step-id": { completedAt: "..." } }
  updatedAt: timestamp(),
});

const documentationSource = object("documentationSource", {
  baseUrl: string(),
  chunksIndexed: number().default(0),
  createdAt: timestamp(),
  errorStr: string().nullable(),
  id: id(),
  lastCrawledAt: timestamp().nullable(),
  name: string(),
  organizationId: reference("organization.id"),
  pageCount: number().default(0),
  status: string(), // "pending" | "crawling" | "completed" | "failed"
  updatedAt: timestamp(),
});

/**
 * A read-only mirror of an issue or pull request from an external developer
 * system. The external system is authoritative; rows here
 * are only ever written from inbound webhooks/backfill/drift reconciliation,
 * never canonically from our side. See docs/adr/0007-mirror-external-issues-prs.md.
 *
 * Synced to clients so the UI can display and search issue/PR data reactively.
 */
// TODO(live-state): composite index (organizationId, externalKey) when supported.
// Until then, externalKey single-column index plus query-side organizationId filter.
const externalEntity = object("externalEntity", {
  id: id(),
  organizationId: reference("organization.id"),
  /** Integration that owns provider calls for this entity. */
  integrationId: reference("integration.id").nullable(),
  provider: string(),
  /** Stable provider-scoped key. Core treats the format as opaque. */
  externalKey: string().index(),
  /** "issue" | "pull_request" */
  type: string(),
  /** Mutable provider-local reference, e.g. `123` or `ENG-456`. */
  shortId: string().nullable(),
  /** Provider-neutral parent used for display and filtering. */
  containerId: string().nullable(),
  containerLabel: string().nullable(),
  containerKind: string().nullable(),
  /** Opaque provider address interpreted only by the owning connector. */
  externalRef: json<Record<string, unknown>>().nullable(),
  // Legacy GitHub address fields. Removed after neutral-reader cutover.
  number: number(),
  repoFullName: string(),
  url: string(),
  title: string(),
  body: string().nullable(),
  state: string(),
  authorLogin: string().nullable(),
  assignees: json<string[]>().default([]),
  labels: json<string[]>().default([]),
  externalCreatedAt: timestamp(),
  externalUpdatedAt: timestamp(),
  closedAt: timestamp().nullable(),
  // PR-only facets, null for issues.
  merged: boolean().nullable(),
  mergedAt: timestamp().nullable(),
  draft: boolean().nullable(),
  headRef: string().nullable(),
  baseRef: string().nullable(),
  lastSyncedAt: timestamp(),
  deletedAt: timestamp().nullable(),
});

/**
 * One thing the team has to resolve for customers, with every concern waiting
 * on it (ADR 0026, CONTEXT.md "Loop"). Only stored facts live here: whether a
 * loop is open, which loops a thread is in, who is responsible and whose name
 * a message goes out under are derived in `@workspace/schemas/loop`.
 */
// TODO(live-state): composite index (organizationId, ownerId) when supported.
const loop = object("loop", {
  /** Who has to move next. A closed loop keeps its last blocker. */
  blocker: enumType(loopBlockerSchema.options).default("us"),
  createdAt: timestamp(),
  id: id(),
  organizationId: reference("organization.id").index(),
  /** Who moves it to resolution. Null until routing picks someone. */
  ownerId: reference("user.id").nullable().index(),
  /** Same scale as `thread.priority`: 0 none, 1 urgent … 4 low. */
  priority: number().default(0),
  /** A closed loop this one may be a regression of. */
  regressionOfId: reference("loop.id").nullable(),
  resolution: enumType(loopResolutionSchema.options).default("unresolved"),
  snooze: json<LoopSnooze | null>().nullable(),
  title: string(),
  updatedAt: timestamp(),
});

/**
 * One thing a customer raised in a thread (CONTEXT.md "Concern"). Belongs to
 * the thread and is attached to exactly one loop.
 */
const concern = object("concern", {
  createdAt: timestamp(),
  /** What was raised and what the customer has added since. */
  gist: string(),
  id: id(),
  loopId: reference("loop.id").index(),
  organizationId: reference("organization.id").index(),
  /**
   * When the concern became owed: the customer's message or the resolution
   * change that made it owed. Timers count from here. Null unless owed.
   */
  owedSince: timestamp().nullable(),
  state: enumType(concernStateSchema.options).default("owed"),
  threadId: reference("thread.id").index(),
  updatedAt: timestamp(),
});

const loopLabel = object("loopLabel", {
  enabled: boolean().default(true),
  id: id(),
  labelId: reference("label.id").index(),
  loopId: reference("loop.id").index(),
});

/** A loop linked to a mirrored external issue or pull request (many-to-many). */
const loopLink = object("loopLink", {
  createdAt: timestamp(),
  externalEntityId: reference("externalEntity.id").index(),
  id: id(),
  loopId: reference("loop.id").index(),
  organizationId: reference("organization.id").index(),
});

/**
 * A loop's one history across its threads, links and the Agent's moves.
 * Everything is recorded; `shown` marks entries that move the story, and
 * `text` is their human sentence, written later by the card writer. Raw
 * messages stay in the thread.
 */
// TODO(live-state): composite index (loopId, occurredAt desc) when supported.
// Until then, single-column indexes plus query-side orderBy("occurredAt").
const historyEntry = object("historyEntry", {
  actor: json<HistoryActor>(),
  concernId: reference("concern.id").nullable(),
  externalEntityId: reference("externalEntity.id").nullable(),
  id: id(),
  /** Mirrors `payload.kind` (`HistoryKind`) so entries filter without json. */
  kind: string().index(),
  loopId: reference("loop.id").index(),
  occurredAt: timestamp().index(),
  organizationId: reference("organization.id").index(),
  payload: json<HistoryPayload>(),
  shown: boolean().default(false),
  text: string().nullable(),
  threadId: reference("thread.id").nullable(),
});

const organizationRelations = createRelations(organization, ({ many }) => ({
  authors: many(author, "organizationId"),
  autonomousActions: many(autonomousAction, "organizationId"),
  documentationSources: many(documentationSource, "organizationId"),
  externalEntities: many(externalEntity, "organizationId"),
  historyEntries: many(historyEntry, "organizationId"),
  integrations: many(integration, "organizationId"),
  invites: many(invite, "organizationId"),
  labels: many(label, "organizationId"),
  loops: many(loop, "organizationId"),
  onboardings: many(onboarding, "organizationId"),
  organizationUsers: many(organizationUser, "organizationId"),
  threadImportRuns: many(threadImportRun, "organizationId"),
  threads: many(thread, "organizationId"),
}));

const organizationUserRelations = createRelations(
  organizationUser,
  ({ one }) => ({
    organization: one(organization, "organizationId"),
    user: one(user, "userId"),
  })
);

const threadRelations = createRelations(thread, ({ one, many }) => ({
  assignedUser: one(user, "assignedUserId"),
  author: one(author, "authorId"),
  concerns: many(concern, "threadId"),
  labels: many(threadLabel, "threadId"),
  messages: many(message, "threadId"),
  organization: one(organization, "organizationId"),
  updates: many(update, "threadId"),
}));

const messageRelations = createRelations(message, ({ one }) => ({
  author: one(author, "authorId"),
  thread: one(thread, "threadId"),
}));

const authorRelations = createRelations(author, ({ one }) => ({
  user: one(user, "userId", false),
}));

const inviteRelations = createRelations(invite, ({ one }) => ({
  creator: one(user, "creatorId"),
  organization: one(organization, "organizationId"),
}));

const integrationRelations = createRelations(integration, ({ one }) => ({
  organization: one(organization, "organizationId"),
}));

const threadImportRunRelations = createRelations(
  threadImportRun,
  ({ one }) => ({
    integration: one(integration, "integrationId"),
    organization: one(organization, "organizationId"),
  })
);

const updateRelations = createRelations(update, ({ one }) => ({
  thread: one(thread, "threadId"),
  user: one(user, "userId"),
}));

const labelRelations = createRelations(label, ({ one, many }) => ({
  loops: many(loopLabel, "labelId"),
  organization: one(organization, "organizationId"),
  threads: many(threadLabel, "labelId"),
}));

const threadLabelRelations = createRelations(threadLabel, ({ one }) => ({
  label: one(label, "labelId"),
  thread: one(thread, "threadId"),
}));

const autonomousActionRelations = createRelations(
  autonomousAction,
  ({ one }) => ({
    organization: one(organization, "organizationId"),
  })
);

const onboardingRelations = createRelations(onboarding, ({ one }) => ({
  organization: one(organization, "organizationId"),
}));

const documentationSourceRelations = createRelations(
  documentationSource,
  ({ one }) => ({
    organization: one(organization, "organizationId"),
  })
);

const externalEntityRelations = createRelations(
  externalEntity,
  ({ one, many }) => ({
    loopLinks: many(loopLink, "externalEntityId"),
    organization: one(organization, "organizationId"),
  })
);

const loopRelations = createRelations(loop, ({ one, many }) => ({
  concerns: many(concern, "loopId"),
  history: many(historyEntry, "loopId"),
  labels: many(loopLabel, "loopId"),
  links: many(loopLink, "loopId"),
  organization: one(organization, "organizationId"),
  owner: one(user, "ownerId"),
  regressionOf: one(loop, "regressionOfId"),
}));

const concernRelations = createRelations(concern, ({ one }) => ({
  loop: one(loop, "loopId"),
  organization: one(organization, "organizationId"),
  thread: one(thread, "threadId"),
}));

const loopLabelRelations = createRelations(loopLabel, ({ one }) => ({
  label: one(label, "labelId"),
  loop: one(loop, "loopId"),
}));

const loopLinkRelations = createRelations(loopLink, ({ one }) => ({
  externalEntity: one(externalEntity, "externalEntityId"),
  loop: one(loop, "loopId"),
  organization: one(organization, "organizationId"),
}));

const historyEntryRelations = createRelations(historyEntry, ({ one }) => ({
  concern: one(concern, "concernId"),
  externalEntity: one(externalEntity, "externalEntityId"),
  loop: one(loop, "loopId"),
  organization: one(organization, "organizationId"),
  thread: one(thread, "threadId"),
}));

// This is a list of emails that are allowed to access the app - will be removed after the beta.
const allowlist = object("allowlist", {
  email: string().unique().index(),
  id: id(),
});

// Landing-page early-access requests. Write-only from the public site (see the
// `earlyAccessRequest` route); never synced to clients.
const earlyAccessRequest = object("earlyAccessRequest", {
  autonomy: string(),
  channels: json<SupportChannel[]>(),
  createdAt: timestamp(),
  // Unique so concurrent first submissions can't create duplicate rows for the
  // same address — the submit mutation relies on the conflict to stay idempotent.
  email: string().unique().index(),
  id: id(),
  volume: string(),
});

/**
 *  Ingesting-related tables
 *
 *  These tables are used to store the data for the ingesting pipeline.
 *  They are not synced to the clients.
 */

const pipelineIdempotencyKey = object("pipelineIdempotencyKey", {
  createdAt: timestamp(),
  hash: string(),
  id: id(),
  key: string().unique().index(),
});

const pipelineJob = object("pipelineJob", {
  createdAt: timestamp(),
  id: id(),
  metadataStr: string().nullable(),
  name: string(),
  status: string(),
  updatedAt: timestamp(),
});

/**
 * Server-only forensic records for background Agent pipeline executions. These
 * rows are deliberately not part of the client-synced surface; the developer
 * tool reads them through the scoped `agentRun.*ForThread` procedures.
 */
const agentRun = object("agentRun", {
  auditIncomplete: boolean().default(false),
  completedAt: timestamp().nullable(),
  createdAt: timestamp().index(),
  id: id(),
  metadataStr: string().nullable(),
  organizationId: reference("organization.id").index(),
  pipelineJobId: string().nullable().index(),
  bullmqJobId: string().nullable().index(),
  queueName: string().nullable(),
  startedAt: timestamp().index(),
  status: string().index(),
  threadId: reference("thread.id").index(),
  updatedAt: timestamp().index(),
});

const agentRunAttempt = object("agentRunAttempt", {
  agentRunId: reference("agentRun.id").index(),
  auditIncomplete: boolean().default(false),
  attemptNumber: number().index(),
  bullmqJobId: string().nullable().index(),
  completedAt: timestamp().nullable(),
  createdAt: timestamp().index(),
  id: id(),
  metadataStr: string().nullable(),
  organizationId: reference("organization.id").index(),
  pipelineJobId: string().nullable().index(),
  queueName: string().nullable(),
  startedAt: timestamp().index(),
  status: string().index(),
  threadId: reference("thread.id").index(),
  updatedAt: timestamp().index(),
});

const agentRunEvent = object("agentRunEvent", {
  agentRunId: reference("agentRun.id").index(),
  attemptId: reference("agentRunAttempt.id").index(),
  causationEventId: string().nullable(),
  emittedAt: timestamp().index(),
  id: id(),
  occurredAt: timestamp().index(),
  organizationId: reference("organization.id").index(),
  payloadHash: string().nullable(),
  payloadStr: string().nullable(),
  phase: string().nullable(),
  processor: string().nullable(),
  sequence: number().index(),
  stepIndex: number().nullable(),
  threadId: reference("thread.id").index(),
  toolCallId: string().nullable(),
  type: string().index(),
});

const agentRunRelations = createRelations(agentRun, ({ one, many }) => ({
  attempts: many(agentRunAttempt, "agentRunId"),
  events: many(agentRunEvent, "agentRunId"),
  organization: one(organization, "organizationId"),
  thread: one(thread, "threadId"),
}));

const agentRunAttemptRelations = createRelations(
  agentRunAttempt,
  ({ one, many }) => ({
    events: many(agentRunEvent, "attemptId"),
    organization: one(organization, "organizationId"),
    run: one(agentRun, "agentRunId"),
    thread: one(thread, "threadId"),
  })
);

const agentRunEventRelations = createRelations(agentRunEvent, ({ one }) => ({
  attempt: one(agentRunAttempt, "attemptId"),
  organization: one(organization, "organizationId"),
  run: one(agentRun, "agentRunId"),
  thread: one(thread, "threadId"),
}));

const migration = object("migration", {
  appliedAt: timestamp(),
  id: id(),
});

// Opaque, one-time WebSocket credentials. This model is server-only: no route
// exposes it and no client load/query includes it.
const connectionToken = object("connectionToken", {
  apiKeyId: string().nullable(),
  consumedAt: timestamp().nullable(),
  createdAt: timestamp(),
  email: string().nullable(),
  expiresAt: timestamp().index(),
  id: id(),
  name: string().nullable(),
  organizationId: string().nullable(),
  principalType: string(),
  tokenHash: string().unique().index(),
  userId: string().nullable(),
  widgetKeyVersion: number().nullable(),
});

export const schema = createSchema({
  // models
  organization,
  author,
  organizationUser,
  thread,
  message,
  user,
  invite,
  integration,
  integrationCredential,
  integrationOAuthState,
  threadImportRun,
  update,
  allowlist,
  earlyAccessRequest,
  label,
  threadLabel,
  autonomousAction,
  agentRun,
  agentRunAttempt,
  agentRunEvent,
  pipelineIdempotencyKey,
  pipelineJob,
  onboarding,
  documentationSource,
  externalEntity,
  loop,
  concern,
  loopLabel,
  loopLink,
  historyEntry,
  migration,
  connectionToken,
  // relations
  organizationUserRelations,
  organizationRelations,
  threadRelations,
  messageRelations,
  authorRelations,
  inviteRelations,
  integrationRelations,
  threadImportRunRelations,
  updateRelations,
  labelRelations,
  threadLabelRelations,
  autonomousActionRelations,
  onboardingRelations,
  documentationSourceRelations,
  externalEntityRelations,
  loopRelations,
  concernRelations,
  loopLabelRelations,
  loopLinkRelations,
  historyEntryRelations,
  agentRunRelations,
  agentRunAttemptRelations,
  agentRunEventRelations,
});
