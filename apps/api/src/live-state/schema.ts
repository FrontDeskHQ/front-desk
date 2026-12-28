import {
  boolean,
  createRelations,
  createSchema,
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
import type { LoopHistoryEntry } from "@workspace/schemas/loop-history";
import type {
  ConcernChange,
  ConcernPlacement,
  LoopActionExecution,
  LoopActionOutcome,
  LoopCard,
  LoopChange,
  LoopNextSteps,
  LoopEvent,
  LoopSnapshot,
} from "@workspace/schemas/loops";
import type { OrganizationSettings } from "@workspace/schemas/organization";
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
  /** The newest message that the Agent has read. */
  agentReadMessageId: string().nullable(),
  organizationId: reference("organization.id"),
  name: string(),
  authorId: reference("author.id"),
  createdAt: timestamp(),
  deletedAt: timestamp().nullable(),
  // Link to a mirrored externalEntity by its externalKey (`provider:owner/repo#number`).
  externalIssueId: string().nullable(),
  externalPrId: string().nullable(),
  externalId: string().nullable(),
  externalOrigin: string().nullable(),
  externalMetadataStr: string().nullable(),
  shortId: number().nullable(),
  // Set when "Import threads" created this thread from provider history. The
  // count of these per organization is the used import allowance.
  importedAt: timestamp().nullable().index(),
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

/** One thing the team has to resolve for customers. See Loop in CONTEXT.md. */
const loop = object("loop", {
  /** `LoopBlocker`. Null once the loop is resolved, and until a run judged it. */
  blocker: string().nullable(),
  /** What the Agent wrote for its owner. Only shown with the same question. */
  card: json<LoopCard>().nullable(),
  createdAt: timestamp(),
  id: id(),
  /** When somebody said it needs nothing. Null again once anything happens. */
  notNeededAt: timestamp().nullable(),
  organizationId: reference("organization.id").index(),
  /** Who moves it to resolution. Null only when the workspace has no members. */
  ownerUserId: reference("user.id").nullable().index(),
  /** Since when something waits that no finished run has looked at. */
  pendingSince: timestamp().nullable(),
  /** `LoopPriority`. Null until a run judged it. */
  priority: string().nullable(),
  /** Closed loop this one may be a regression of. */
  regressionOfLoopId: reference("loop.id").nullable(),
  /** `LoopResolution`. Whether the loop is open is derived, never stored. */
  resolution: string().default("unresolved"),
  /** Hidden until then. Null again once a customer writes about it. */
  snoozedUntil: timestamp().nullable(),
  title: string(),
  updatedAt: timestamp(),
});

/** A label on a loop. */
const loopLabel = object("loopLabel", {
  /** False once it was removed. */
  enabled: boolean().default(true),
  /** `<loopId>:<labelId>`, so a loop has each label once. */
  id: id(),
  labelId: reference("label.id"),
  loopId: reference("loop.id").index(),
});

/** One thing a customer raised in a thread. See Concern in CONTEXT.md. */
const concern = object("concern", {
  /** Settling it does nothing for other customers (see `isLoopShareable`). */
  accountSpecific: boolean().default(false),
  createdAt: timestamp(),
  /** What was raised and what the customer has added since. */
  gist: string(),
  id: id(),
  loopId: reference("loop.id").index(),
  organizationId: reference("organization.id").index(),
  /** `ConcernState` */
  state: string().default("owed"),
  threadId: reference("thread.id").index(),
  updatedAt: timestamp(),
});

/**
 * Run record of the thread pipeline: one readable row per finished run, written
 * once and never changed. Failures are in the loop engine's logs. Server-only;
 * no organization relation exposes these rows to Live-State clients.
 */
const threadRun = object("threadRun", {
  completedAt: timestamp(),
  /** What it changed about concerns it knew. Null on runs from before it did. */
  concernChanges: json<ConcernChange[]>().nullable(),
  /** `<threadId>:<number>`, so a run can only be saved once. */
  id: id(),
  /** The messages that triggered the run: those no earlier run covers. */
  messageIds: json<string[]>(),
  number: number(),
  organizationId: reference("organization.id").index(),
  /** Where it put new concerns, and why. Null on runs from before it did. */
  placements: json<ConcernPlacement[]>().nullable(),
  startedAt: timestamp().index(),
  threadId: reference("thread.id").index(),
});

/**
 * Run record of the loop pipeline, written when the run starts. What triggered
 * it are the `loopEvent` rows that point to it. Server-only, like `threadRun`.
 */
const loopRun = object("loopRun", {
  /** What it did about the loop's actions. Null until it finishes. */
  actions: json<LoopActionOutcome[]>().nullable(),
  /** Null until the run finishes. A loop has at most one unfinished run. */
  completedAt: timestamp().nullable(),
  /** What became of every waiting action. Null until it finishes. */
  execution: json<LoopActionExecution[]>().nullable(),
  /** `<loopId>:<number>`, so two workers can't start the same run. */
  id: id(),
  loopId: reference("loop.id").index(),
  /** How it chose what to do next. Null until it finishes. */
  nextSteps: json<LoopNextSteps>().nullable(),
  number: number(),
  organizationId: reference("organization.id").index(),
  /**
   * What the run believed about the loop. Null until it finishes, or when every
   * thread of the loop was deleted.
   */
  snapshot: json<LoopSnapshot>().nullable(),
  startedAt: timestamp().index(),
});

/**
 * Something the Agent wants to change on a loop. Later runs update or withdraw
 * it, and leave it alone otherwise. See Action in CONTEXT.md.
 */
const loopAction = object("loopAction", {
  change: json<LoopChange>(),
  createdAt: timestamp(),
  /** Who wrote it. Null for what the Agent proposed. */
  createdByUserId: reference("user.id").nullable(),
  /** Who sent, accepted or rejected it. Null before that, or when the Agent did it. */
  decidedByUserId: reference("user.id").nullable(),
  /** Waits until this one is executed, and goes if it is rejected. */
  dependsOnActionId: reference("loopAction.id").nullable(),
  editedAt: timestamp().nullable(),
  /** Who changed the draft. From then on the Agent leaves it alone. */
  editedByUserId: reference("user.id").nullable(),
  /** The Agent's start with the id of the run that proposed it. */
  id: id(),
  loopId: reference("loop.id").index(),
  /** The message an executed reply sent. */
  messageId: reference("message.id").nullable(),
  organizationId: reference("organization.id").index(),
  reason: string(),
  /** A reply is on its way: it goes out then. It can be stopped until it does. */
  sendAt: timestamp().nullable().index(),
  /** `LoopActionStatus` */
  status: string(),
  updatedAt: timestamp(),
});

/** Something a loop run has to look at. Server-only. */
const loopEvent = object("loopEvent", {
  createdAt: timestamp().index(),
  event: json<LoopEvent>(),
  id: id(),
  loopId: reference("loop.id").index(),
  /** The run it triggered. Null while it waits for the loop's next run. */
  loopRunId: reference("loopRun.id").nullable().index(),
  organizationId: reference("organization.id").index(),
});

/** One thing that happened on a loop. Only ever added to. */
const loopHistoryEntry = object("loopHistoryEntry", {
  createdAt: timestamp(),
  entry: json<LoopHistoryEntry>(),
  /** When it happened: for a message, when it was sent. */
  happenedAt: timestamp(),
  /** Sorts by when it was recorded. */
  id: id(),
  loopId: reference("loop.id").index(),
  organizationId: reference("organization.id").index(),
});
const organizationRelations = createRelations(organization, ({ many }) => ({
  authors: many(author, "organizationId"),
  concerns: many(concern, "organizationId"),
  documentationSources: many(documentationSource, "organizationId"),
  externalEntities: many(externalEntity, "organizationId"),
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
  author: one(author, "authorId"),
  concerns: many(concern, "threadId"),
  messages: many(message, "threadId"),
  organization: one(organization, "organizationId"),
  updates: many(update, "threadId"),
}));

const loopRelations = createRelations(loop, ({ one, many }) => ({
  actions: many(loopAction, "loopId"),
  concerns: many(concern, "loopId"),
  history: many(loopHistoryEntry, "loopId"),
  labels: many(loopLabel, "loopId"),
  organization: one(organization, "organizationId"),
  owner: one(user, "ownerUserId"),
}));

const loopActionRelations = createRelations(loopAction, ({ one }) => ({
  loop: one(loop, "loopId"),
}));
const loopHistoryEntryRelations = createRelations(
  loopHistoryEntry,
  ({ one }) => ({ loop: one(loop, "loopId") })
);
const loopLabelRelations = createRelations(loopLabel, ({ one }) => ({
  label: one(label, "labelId"),
  loop: one(loop, "loopId"),
}));

const concernRelations = createRelations(concern, ({ one }) => ({
  loop: one(loop, "loopId"),
  organization: one(organization, "organizationId"),
  thread: one(thread, "threadId"),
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

const labelRelations = createRelations(label, ({ one }) => ({
  organization: one(organization, "organizationId"),
}));

const onboardingRelations = createRelations(onboarding, ({ one }) => ({
  organization: one(organization, "organizationId"),
}));

const documentationSourceRelations = createRelations(
  documentationSource,
  ({ one }) => ({
    organization: one(organization, "organizationId"),
  })
);

const externalEntityRelations = createRelations(externalEntity, ({ one }) => ({
  organization: one(organization, "organizationId"),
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
  loop,
  loopLabel,
  concern,
  threadRun,
  loopRun,
  loopAction,
  loopEvent,
  loopHistoryEntry,
  onboarding,
  documentationSource,
  externalEntity,
  migration,
  connectionToken,
  // relations
  organizationUserRelations,
  organizationRelations,
  threadRelations,
  loopRelations,
  loopActionRelations,
  loopHistoryEntryRelations,
  loopLabelRelations,
  concernRelations,
  messageRelations,
  authorRelations,
  inviteRelations,
  integrationRelations,
  threadImportRunRelations,
  updateRelations,
  labelRelations,
  onboardingRelations,
  documentationSourceRelations,
  externalEntityRelations,
});
