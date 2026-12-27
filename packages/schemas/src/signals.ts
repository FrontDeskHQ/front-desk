import { z } from "zod";

// --- Grounding (reply's action-gate input) --------------------------------

/**
 * A reply's [grounding](../../CONTEXT.md): its claim about what backs the draft
 * (see ADR 0013). Named a class rather than a score because a class can name
 * evidence and a number cannot.
 *
 * Flat rather than a union on `class`: a malformed emission must degrade to
 * `inferred`, never throw and take the whole run with it.
 */
export const replyGroundingSchema = z.object({
  class: z.enum(["documented", "state_report", "inferred"]),
  /** `state_report` only: URL of the issue / PR whose state the draft reports. */
  entityUrl: z.string().nullish(),
  /**
   * `documented` only: pages the draft was written from. The documentation
   * index keys pages by URL.
   */
  sources: z.array(z.string()).default([]),
});
export type ReplyGrounding = z.infer<typeof replyGroundingSchema>;

/** A claim to nothing, which never auto-sends. */
export const inferredGrounding = (): ReplyGrounding => ({
  class: "inferred",
  entityUrl: null,
  sources: [],
});

// --- Action vocabulary ----------------------------------------------------

export const replyActionSchema = z.object({
  draftMarkdown: z.string(),
  /**
   * Absent on a human-composed draft, and read as `inferred`. A malformed
   * emission (`class: "confident"`, `sources` as a string) degrades to
   * `inferred` here rather than failing the parse: the action set is parsed as
   * a unit, so throwing would discard a whole run over a field whose only power
   * is to *grant* autonomy.
   *
   * The callback form matters: a bare value would hand every malformed reply
   * the same object, and its `sources` array with it.
   */
  grounding: replyGroundingSchema.optional().catch(() => inferredGrounding()),
  kind: z.literal("reply"),
});
export type ReplyAction = z.infer<typeof replyActionSchema>;

export const linkPrActionSchema = z.object({
  kind: z.literal("link_pr"),
  prUrl: z.string(),
});
export type LinkPrAction = z.infer<typeof linkPrActionSchema>;

/**
 * Point a thread at an already-mirrored [external issue](../../CONTEXT.md).
 * Local-only and reversible: it writes `thread.externalIssueId` and posts
 * nothing upstream — deliberately *not* mirroring `link_pr`, which invokes
 * `pr-tracker/link` to leave a back-reference comment.
 */
export const linkIssueActionSchema = z.object({
  /** Canonical URL of the mirrored issue; the handler routes by it. */
  issueUrl: z.string(),
  kind: z.literal("link_issue"),
});
export type LinkIssueAction = z.infer<typeof linkIssueActionSchema>;

/**
 * File a new external issue and link it to the thread in one atomic handler.
 * Non-reversible. The body must reproduce the *problem*, never the reporter:
 * issues can land in a public repo, and the authed thread-link footer is the
 * only path back to the customer.
 */
export const createIssueActionSchema = z.object({
  // Non-empty at the schema level, not just in `normalize`: filing is
  // non-reversible, so an empty-titled issue cannot be withdrawn once created.
  // `reply` gets the equivalent guard from `REPLY_DRAFT_EMPTY` at execution.
  body: z.string().trim().min(1),
  kind: z.literal("create_issue"),
  title: z.string().trim().min(1),
});
export type CreateIssueAction = z.infer<typeof createIssueActionSchema>;

export const applyLabelActionSchema = z.object({
  kind: z.literal("apply_label"),
  labelId: z.string(),
});
export type ApplyLabelAction = z.infer<typeof applyLabelActionSchema>;

export const actionSchema = z.discriminatedUnion("kind", [
  replyActionSchema,
  linkPrActionSchema,
  linkIssueActionSchema,
  createIssueActionSchema,
  applyLabelActionSchema,
]);
export type Action = z.infer<typeof actionSchema>;

export const ACTION_KINDS = [
  "reply",
  "link_pr",
  "link_issue",
  "create_issue",
  "apply_label",
  "set_priority",
  "set_title",
  "set_resolution",
] as const;
export const actionKindSchema = z.enum(ACTION_KINDS);
export type ActionKind = z.infer<typeof actionKindSchema>;

// --- Reversibility --------------------------------------------------------

export const REVERSIBLE_ACTIONS: ReadonlySet<ActionKind> = new Set([
  "apply_label",
  // Local-only: `link_issue` writes `thread.externalIssueId` and posts nothing
  // upstream, so restoring the previous id fully undoes it.
  "link_issue",
]);

/** Whether rolling back a failed bundle restores the world. */
export const isReversible = (action: Action): boolean =>
  REVERSIBLE_ACTIONS.has(action.kind);

/**
 * Actions that settle a thread's single issue link. A thread links one issue,
 * so a bundle may hold at most one of them: `create_issue` already links what it
 * files, and pairing it with `link_issue` would need the created issue's id to
 * flow from one executed step into the next, which ADR 0003's executor
 * deliberately cannot do.
 */
export const ISSUE_ACTION_KINDS: ReadonlySet<ActionKind> = new Set([
  "link_issue",
  "create_issue",
]);
export const isIssueAction = (action: Action): boolean =>
  ISSUE_ACTION_KINDS.has(action.kind);

// --- Autonomy -------------------------------------------------------------

export const autonomyLevelSchema = z.enum(["off", "suggest", "auto"]);
export type AutonomyLevel = z.infer<typeof autonomyLevelSchema>;

export const actionAutonomyMapSchema = z.partialRecord(
  actionKindSchema,
  autonomyLevelSchema
);
export type ActionAutonomyMap = z.infer<typeof actionAutonomyMapSchema>;

/**
 * Per-kind starting autonomy, split by audience rather than reversibility.
 * Actions that stay inside the team's own tools (labels, priority, title, issue
 * and PR links) start at `auto`; each still passes its own evidence or gate
 * before it runs. The ones that reach past the team start at `suggest`: `reply`
 * because the customer reads it, `create_issue` because it adds new work to the
 * tracker, and `set_resolution` because it decides what customers are told. All
 * may still be raised to `auto`.
 */
export const DEFAULT_ACTION_AUTONOMY: Record<ActionKind, AutonomyLevel> = {
  apply_label: "auto",
  create_issue: "suggest",
  link_issue: "auto",
  link_pr: "auto",
  reply: "suggest",
  set_priority: "auto",
  set_resolution: "suggest",
  set_title: "auto",
};

export function getDefaultActionAutonomy(): Record<ActionKind, AutonomyLevel> {
  return { ...DEFAULT_ACTION_AUTONOMY };
}

/**
 * Kinds an org may raise all the way to `auto`. Reversible actions qualify by
 * construction (undo is a receipt away), and so do the ones that only change a
 * loop. Three non-reversible kinds also qualify: `create_issue`, whose `auto` has a deterministic destination in the
 * org's default issue target; `link_pr`, whose only outside effect is a
 * back-reference comment on the team's own PR; and `reply`, which earns it only
 * through its [action gate](../../CONTEXT.md) — `auto` on reply means "auto
 * when grounded" (ADR 0013, which reverses the earlier cap on customer-facing
 * actions).
 *
 * A future kind left out of this set stops at `suggest`.
 */
export const AUTO_CAPABLE_ACTIONS: ReadonlySet<ActionKind> = new Set([
  ...REVERSIBLE_ACTIONS,
  "create_issue",
  "link_pr",
  "reply",
  "set_priority",
  "set_resolution",
  "set_title",
]);

/**
 * [Action availability](../../CONTEXT.md): whether the org *can* perform an
 * action at all, resolved before the Agent runs so the prompt and the output
 * schema never offer a move that cannot execute. Distinct from autonomy, which
 * is whether the org has *permitted* the Agent — an unavailable action is not
 * "off", and folding the two together would both lose that distinction and
 * waste the run when the whole set is discarded.
 *
 * Only kinds that need an explicit rule appear here. The rest self-gate on
 * evidence: with no mirrored PRs there is no candidate, so `link_pr` is never
 * proposed. `create_issue` needs no evidence, so it needs this.
 */
export interface ActionAvailability {
  /**
   * True when the org has a usable [default issue target](../../CONTEXT.md)
   * (explicit or first-available fallback) *and* the thread does not already
   * link an issue — a thread links a single issue, so filing a second one can
   * only fail at execution.
   */
  create_issue: boolean;
}

// --- PR embedding index (FRO-203) -----------------------------------------

/**
 * Contract for a `pr-index` job: the API enqueues one after every mirror write
 * that touches an [external pull request](../../CONTEXT.md); the worker embeds
 * it (title + body + head ref) and upserts it into the PR vector index with an
 * `eligible` flag (open, non-draft).
 *
 * The worker derives eligibility itself from `state`/`draft` rather than
 * trusting a precomputed flag, so the mirror row stays the single source of
 * truth. A `deleted` job signals the mirror row was soft-deleted (issue/PR
 * removed or transferred out) and the vector should be dropped — it carries
 * only the identity fields, since none of the embed content is meaningful for a
 * delete.
 */
const prIndexIdentity = {
  /** Mirror row id (`externalEntity.id`); stored on the vector so a hit can
   * be resolved back to the FrontDesk PR row. */
  externalEntityId: z.string(),
  /** Provider-agnostic key `provider:owner/repo#number`; the vector's identity. */
  externalKey: z.string(),
  organizationId: z.string(),
};

/** Upsert variant: embed the PR and (re)index it with a derived `eligible` flag. */
export const prIndexUpsertSchema = z.object({
  ...prIndexIdentity,
  body: z.string().nullable(),
  deleted: z.literal(false).optional(),
  /** Draft flag; a draft PR is never eligible. */
  draft: z.boolean().nullable(),
  headRef: z.string().nullable(),
  number: z.number(),
  provider: z.string(),
  repoFullName: z.string(),
  /** Upstream PR state ("open" | "closed"); drives eligibility. */
  state: z.string(),
  title: z.string(),
  url: z.string(),
});

/** Delete variant: drop the vector. Carries only identity — no embed content.
 * Strict so a payload with stray embed keys fails instead of silently parsing
 * as an identity-only delete. */
export const prIndexDeleteSchema = z.strictObject({
  ...prIndexIdentity,
  deleted: z.literal(true),
});

export const prIndexJobDataSchema = z.union([
  prIndexUpsertSchema,
  prIndexDeleteSchema,
]);
export type PrIndexJobData = z.infer<typeof prIndexJobDataSchema>;
/** The upsert (embed-and-index) variant, narrowed from a non-`deleted` job. */
export type PrIndexUpsertJobData = z.infer<typeof prIndexUpsertSchema>;

// --- Issue embedding index (FRO-217) --------------------------------------

/**
 * Contract for an `issue-index` job, the [issue index](../../CONTEXT.md)'s
 * counterpart to `pr-index`: the API enqueues one after every mirror write that
 * touches an external issue, and the worker embeds it (title + body) into the
 * issue vector collection.
 *
 * **There is no eligibility flag.** Every non-deleted issue is indexed and
 * searchable regardless of open/closed state — a closed issue is frequently the
 * best link a thread can have. `state` rides along in the payload so the Agent
 * can weigh it; the index never filters on it.
 *
 * A `deleted` job signals the mirror row was soft-deleted (issue removed or
 * transferred out) and the vector should be dropped; it carries only the
 * identity fields, since no embed content is meaningful for a delete.
 */
const issueIndexIdentity = {
  /** Mirror row id (`externalEntity.id`), stored on the vector so a hit can be
   * resolved back to the FrontDesk issue row. */
  externalEntityId: z.string(),
  /** Provider-agnostic key `provider:owner/repo#number`; the vector's identity. */
  externalKey: z.string(),
  organizationId: z.string(),
};

/** Upsert variant: embed the issue and (re)index it. */
export const issueIndexUpsertSchema = z.object({
  ...issueIndexIdentity,
  body: z.string().nullable(),
  containerLabel: z.string().optional(),
  deleted: z.literal(false).optional(),
  number: z.number(),
  provider: z.string(),
  repoFullName: z.string(),
  shortId: z.string().optional(),
  /** Upstream issue state ("open" | "closed"); carried, never filtered on. */
  state: z.string(),
  title: z.string(),
  url: z.string(),
});

/** Delete variant: drop the vector. Identity only — strict so a payload with
 * stray embed keys fails instead of silently parsing as a delete. */
export const issueIndexDeleteSchema = z.strictObject({
  ...issueIndexIdentity,
  deleted: z.literal(true),
});

export const issueIndexJobDataSchema = z.union([
  issueIndexUpsertSchema,
  issueIndexDeleteSchema,
]);
export type IssueIndexJobData = z.infer<typeof issueIndexJobDataSchema>;
/** The upsert (embed-and-index) variant, narrowed from a non-`deleted` job. */
export type IssueIndexUpsertJobData = z.infer<typeof issueIndexUpsertSchema>;

export const PRIORITY_LABELS: Record<number, string> = {
  0: "No priority",
  1: "Low priority",
  2: "Medium priority",
  3: "High priority",
  4: "Urgent priority",
};
