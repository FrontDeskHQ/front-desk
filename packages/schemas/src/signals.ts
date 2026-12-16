import { z } from "zod";

export { sanitizeAgentReadReasoning } from "./sanitize-agent-read-reasoning";

const stableHash = (value: string): string => {
  let hash = 2_166_136_261;
  for (let i = 0; i < value.length; i++) {
    const codePoint = value.codePointAt(i) ?? 0;
    hash = Math.imul((hash + codePoint) % 4_294_967_296, 16_777_619);
    if (hash < 0) {
      hash += 4_294_967_296;
    }
  }
  return (hash % 4_294_967_296).toString(16).padStart(8, "0");
};

// --- Grounding (reply's action-gate input) --------------------------------

/**
 * A reply's [grounding](../../CONTEXT.md): its claim about what backs the draft
 * (see ADR 0013). Named a class rather than a score because a class can name
 * evidence and a number cannot — and because "confidence" already means
 * {@link InlineSuggestion.confidence}, an unrelated 0–1 classifier output.
 *
 * Flat rather than a union on `class`: a malformed emission must degrade to
 * `inferred`, never throw and take the whole synthesis run with it.
 */
export const replyGroundingSchema = z.object({
  class: z.enum(["documented", "state_report", "inferred"]),
  /** `state_report` only: URL of the issue / PR whose state the draft reports. */
  entityUrl: z.string().nullish(),
  /**
   * `documented` only: pages the draft was written from. The documentation
   * index keys pages by URL, so these are also `docId`s in `related_docs`.
   */
  sources: z.array(z.string()).default([]),
});
export type ReplyGrounding = z.infer<typeof replyGroundingSchema>;
export type GroundingClass = ReplyGrounding["class"];

/** A claim to nothing, which never auto-sends. */
export const inferredGrounding = (): ReplyGrounding => ({
  class: "inferred",
  entityUrl: null,
  sources: [],
});

/**
 * Canonical form of what a reply reported, compared across runs so the Agent
 * cannot send two replies in a row saying the same thing. `entityState` is what
 * makes a PR going open → merged worth speaking about again.
 *
 * Canonical JSON rather than a digest, on purpose. This value decides whether a
 * reply may auto-send, and it is only ever compared for equality and stored on
 * the receipt — so hashing buys nothing and costs collisions, where two
 * genuinely different states would read as "nothing new to say" and silently
 * hold a reply the customer should have received. A digest small enough to be
 * tidy is a digest big enough to collide; the exact value cannot. It also
 * leaves the receipt readable, which is what anyone debugging a held reply
 * wants to see.
 *
 * JSON rather than a joined string because sources and `entityUrl` are URLs,
 * where `,` is a legal sub-delimiter: `["a,b"]` and `["a", "b"]` would flatten
 * to the same segment.
 */
export const replyStateFingerprint = (
  grounding: ReplyGrounding,
  entityState?: string | null
): string =>
  JSON.stringify([
    grounding.class,
    [...grounding.sources].sort(),
    grounding.entityUrl?.trim() ?? "",
    entityState ?? "",
  ]);

// --- Action vocabulary ----------------------------------------------------

// Synthesis-track actions: composed by the synthesis LLM into a ThreadRead.
export const replyActionSchema = z.object({
  draftMarkdown: z.string(),
  /**
   * Absent on a human-composed draft, and read as `inferred`. A malformed
   * emission (`class: "confident"`, `sources` as a string) degrades to
   * `inferred` here rather than failing the parse: the action set is parsed as
   * a unit, so throwing would discard a whole synthesis run over a field whose
   * only power is to *grant* autonomy.
   *
   * The callback form matters: a bare value would hand every malformed reply
   * the same object, and its `sources` array with it.
   */
  grounding: replyGroundingSchema.optional().catch(() => inferredGrounding()),
  kind: z.literal("reply"),
});
export type ReplyAction = z.infer<typeof replyActionSchema>;

export const markDuplicateActionSchema = z.object({
  kind: z.literal("mark_duplicate"),
  targetThreadId: z.string(),
});
export type MarkDuplicateAction = z.infer<typeof markDuplicateActionSchema>;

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

// --- Thread status taxonomy -----------------------------------------------

/**
 * The four thread statuses. The numbering is a bare enumeration, **not** an
 * ordering: "live", "finished" and "syncs upstream" are three different subsets
 * of it and none of them is expressible as a `>=` comparison. Always test
 * membership (see [ADR 0015](../../../docs/adr/0015-witness-gated-thread-finishing.md)).
 *
 * `3` is retired: it was Closed, which merged into Done (FRO-228). Existing
 * rows were migrated, and {@link threadStatusSchema} rejects it on write.
 */
export const STATUS_OPEN = 0;
export const STATUS_IN_PROGRESS = 1;
export const STATUS_DONE = 2;
export const STATUS_DUPLICATED = 4;

export const THREAD_STATUSES: readonly number[] = [
  STATUS_OPEN,
  STATUS_IN_PROGRESS,
  STATUS_DONE,
  STATUS_DUPLICATED,
];

export const isThreadStatus = (status: number): boolean =>
  THREAD_STATUSES.includes(status);

/** The retired Closed value, kept only to read records written before FRO-228. */
const LEGACY_STATUS_CLOSED = 3;

/**
 * Maps a status read from a record written before the merge (an undo
 * snapshot, a stored agent proposal) onto the current taxonomy. Never use it
 * on user input: write paths reject the retired value instead.
 */
export const fromStoredStatus = (status: number): number =>
  status === LEGACY_STATUS_CLOSED ? STATUS_DONE : status;

/** The status any write path accepts. */
export const threadStatusSchema = z
  .number()
  .int()
  .refine(isThreadStatus, { message: "Unknown thread status" });

/** A thread that has left the working set, whatever the outcome. */
export const FINISHED_STATUSES: ReadonlySet<number> = new Set([
  STATUS_DONE,
  STATUS_DUPLICATED,
]);

/**
 * The finished statuses that settle the customer's need. A strict subset of
 * {@link FINISHED_STATUSES}: `DUPLICATED` is deliberately absent, because the
 * need moved to another thread rather than being settled. The name predates
 * FRO-232, when these statuses also closed the linked external issue; they no
 * longer reach outside FrontDesk.
 */
export const UPSTREAM_SYNCING_STATUSES: ReadonlySet<number> = new Set([
  STATUS_DONE,
]);

export const isFinishedStatus = (status: number): boolean =>
  FINISHED_STATUSES.has(status);
export const syncsUpstream = (status: number): boolean =>
  UPSTREAM_SYNCING_STATUSES.has(status);

/**
 * What justifies finishing a thread, and the input to `set_status`'s
 * [action gate](../../../CONTEXT.md). A named class carrying its own evidence,
 * not a self-reported score — the same reasoning that made
 * [grounding](../../../docs/adr/0013-grounded-auto-reply.md) a class. Kept
 * distinct from grounding (a property of a reply's prose) and from
 * `inlineSuggestion.confidence` (a classifier scalar).
 */
export const STATUS_WITNESS_CLASSES = [
  /** The customer said so in-thread. Justifies DONE. */
  "customer_confirmed",
  /** A linked PR merged, or a linked issue closed. Justifies DONE. */
  "entity_settled",
  /**
   * The thread went quiet after the team replied. Justifies DONE, and is the
   * one class that may finish without a reply.
   */
  "abandoned",
  /** Everything else. Never auto-executes. */
  "inferred",
] as const;
export const statusWitnessClassSchema = z.enum(STATUS_WITNESS_CLASSES);
export type StatusWitnessClass = z.infer<typeof statusWitnessClassSchema>;

/** Provider-neutral customer impact of a finished external entity. */
export const EXTERNAL_ENTITY_OUTCOMES = [
  "delivered",
  "declined",
  "superseded",
  "unknown",
] as const;
export const externalEntityOutcomeSchema = z.enum(EXTERNAL_ENTITY_OUTCOMES);
export type ExternalEntityOutcome = z.infer<typeof externalEntityOutcomeSchema>;

export const statusWitnessSchema = z
  .object({
    class: statusWitnessClassSchema,
    /** Required for `entity_settled`; ignored by the other witness classes. */
    outcome: externalEntityOutcomeSchema.optional(),
    /**
     * What the class points at: message ids for `customer_confirmed`, the
     * external entity id for `entity_settled`. Empty for `abandoned` (the trigger
     * is the evidence) and for `inferred` (there is none).
     *
     * Required rather than defaulted: a `.default()` here diverges the schema's
     * input and output types, and this schema sits inside the discriminated union
     * the synthesis parse schema is built from.
     */
    sources: z.array(z.string()),
  })
  .superRefine((witness, context) => {
    if (witness.class === "entity_settled" && witness.outcome === undefined) {
      context.addIssue({
        code: "custom",
        message: "entity_settled requires an outcome",
        path: ["outcome"],
      });
    }
  });
export type StatusWitness = z.infer<typeof statusWitnessSchema>;

/** Which witness class may finish a thread into which status. */
export const WITNESS_JUSTIFIES: Record<
  StatusWitnessClass,
  ReadonlySet<number>
> = {
  abandoned: new Set([STATUS_DONE]),
  customer_confirmed: new Set([STATUS_DONE]),
  entity_settled: new Set([STATUS_DONE]),
  inferred: new Set<number>(),
};

// Emitted directly by the label classifier, the sole writer of
// `thread.inlineSuggestions` (ADR 0014).
export const applyLabelActionSchema = z.object({
  kind: z.literal("apply_label"),
  labelId: z.string(),
});
export type ApplyLabelAction = z.infer<typeof applyLabelActionSchema>;

/**
 * A synthesis action — [ADR 0014](../../../docs/adr/0014-status-is-a-synthesis-action.md).
 *
 * `witness` is required only for a move into a {@link FINISHED_STATUSES}
 * status, and is the input to this kind's action gate. A move between live
 * statuses carries none, because nothing gates it.
 *
 * `nullish`, not `optional`: structured output emits an absent field as `null`,
 * and a live-status move legitimately has no witness, so `null` is the common
 * case rather than a malformed one. The `catch` mirrors `grounding` on
 * {@link replyActionSchema}: the action set is parsed as a unit, and a witness
 * can only ever *grant* autonomy, so a malformed one degrades to none — the
 * gate then denies any finish — instead of throwing away a whole run.
 */
export const setStatusActionSchema = z.object({
  kind: z.literal("set_status"),
  status: z.number().int(),
  witness: statusWitnessSchema.nullish().catch(() => undefined),
});
export type SetStatusAction = z.infer<typeof setStatusActionSchema>;

export const actionSchema = z.discriminatedUnion("kind", [
  replyActionSchema,
  markDuplicateActionSchema,
  linkPrActionSchema,
  linkIssueActionSchema,
  createIssueActionSchema,
  applyLabelActionSchema,
  setStatusActionSchema,
]);
export type Action = z.infer<typeof actionSchema>;

export const ACTION_KINDS = [
  "reply",
  "mark_duplicate",
  "link_pr",
  "link_issue",
  "create_issue",
  "apply_label",
  "set_status",
] as const;
export const actionKindSchema = z.enum(ACTION_KINDS);
export type ActionKind = z.infer<typeof actionKindSchema>;

export const ACTION_KIND_LABEL: Record<ActionKind, string> = {
  apply_label: "Apply label",
  create_issue: "File issue",
  link_issue: "Link issue",
  link_pr: "Link pull request",
  mark_duplicate: "Mark duplicate",
  reply: "Just reply",
  set_status: "Set status",
};

/**
 * Short verb phrases used to compose compound-bundle button copy, e.g.
 * "Reply and close" or "Reply and do 2 actions". Lower-cased so they read
 * naturally mid-sentence; the leading verb is capitalized at render time.
 */
export const ACTION_KIND_VERB: Record<ActionKind, string> = {
  apply_label: "apply label",
  create_issue: "file issue",
  link_issue: "link issue",
  link_pr: "link PR",
  mark_duplicate: "mark duplicate",
  reply: "reply",
  set_status: "set status",
};

/**
 * Past-tense phrases for actions that already ran — the Agent's own moves,
 * reported back to the human who still has to rule on their siblings. Written
 * as the Agent doing them ("Agent replied"), because it did: these are the
 * `auto` half of a bundle, executed without anyone approving them.
 */
export const ACTION_KIND_VERB_PAST: Record<ActionKind, string> = {
  apply_label: "applied a label",
  create_issue: "filed an issue",
  link_issue: "linked an issue",
  link_pr: "linked a pull request",
  mark_duplicate: "marked this a duplicate",
  reply: "replied",
  set_status: "set the status",
};

// --- Reversibility + track partition --------------------------------------

export const REVERSIBLE_ACTIONS: ReadonlySet<ActionKind> = new Set([
  "apply_label",
  "set_status",
  "mark_duplicate",
  // Local-only: `link_issue` writes `thread.externalIssueId` and posts nothing
  // upstream, so restoring the previous id fully undoes it.
  "link_issue",
]);

/**
 * Reversibility is a property of the *action*, not only of its kind:
 * `set_status` is fully reversible between live statuses, but a move into a
 * {@link syncsUpstream} status ends a conversation the customer may think is
 * live, which `compensate` can't take back. (These statuses no longer touch
 * a linked external issue; see the ADR 0015 amendment.)
 *
 * This answers only "does rolling back a failed bundle restore the world".
 * Undo is still offered for a finishing status: it restores our column.
 */
export const isReversible = (action: Action): boolean => {
  if (action.kind === "set_status") {
    // A stored proposal may carry the retired Closed value, which the handler
    // writes as Done, so classify it as Done.
    return !syncsUpstream(fromStoredStatus(action.status));
  }
  return REVERSIBLE_ACTIONS.has(action.kind);
};

/**
 * Split by consequence, not cost (ADR 0014). `set_status` sits here because
 * finishing a thread ends a customer conversation and closes a linked issue
 * upstream; `apply_label` is the one genuinely local enrichment left.
 */
export const SYNTHESIS_ACTION_KINDS: ReadonlySet<ActionKind> = new Set([
  "reply",
  "mark_duplicate",
  "link_pr",
  "link_issue",
  "create_issue",
  "set_status",
]);
export const INLINE_ACTION_KINDS: ReadonlySet<ActionKind> = new Set([
  "apply_label",
]);
/**
 * Actions that settle a thread's single issue link. At most one may appear
 * across primary and alternatives — a thread links one issue — and the two may
 * never be bundled together: `create_issue` already links what it files, so
 * pairing it with `link_issue` would need the created issue's id to flow from
 * one executed step into the next, which ADR 0003's executor deliberately
 * cannot do.
 */
export const ISSUE_ACTION_KINDS: ReadonlySet<ActionKind> = new Set([
  "link_issue",
  "create_issue",
]);
export const isIssueAction = (action: Action): boolean =>
  ISSUE_ACTION_KINDS.has(action.kind);

export const isSynthesisAction = (action: Action): boolean =>
  SYNTHESIS_ACTION_KINDS.has(action.kind);
export const isInlineAction = (action: Action): boolean =>
  INLINE_ACTION_KINDS.has(action.kind);

// --- ThreadRead -----------------------------------------------------------

export const threadReadSchema = z.object({
  alternatives: z.array(actionSchema).optional(),
  /** ISO timestamp when synthesis produced this read. */
  createdAt: z.string().optional(),
  dismissedAt: z.string().optional(),
  /**
   * Actions of *this* read that have already run — today only the autonomous
   * path writes it, when part of a bundle executed and the rest was retained
   * for a human. Deliberately outside `primary` (nothing here is selectable or
   * re-executable) and outside {@link fingerprintAgentRead} (it adds context,
   * not actions, so a card rendered before the execution stays acceptable).
   */
  executed: z.array(actionSchema).optional(),
  primary: z.array(actionSchema),
  reasoning: z.string(),
  /** Actionable output: the imperative next move, tied to `primary`. */
  recommendation: z.string().trim().min(1),
  sourceInputMessageId: z.string(),
  /** Thread summary: the customer situation (what they want or reported). */
  summary: z.string(),
  urgencyScore: z.number().min(0).max(100),
});
export type ThreadRead = z.infer<typeof threadReadSchema>;

/**
 * Key-sorted JSON so fingerprints survive jsonb / live-state key-order
 * reshuffles. Array order is kept: primary action sequence is meaningful.
 * `undefined` is dropped on objects and nullified in arrays, matching
 * `JSON.stringify`.
 */
const canonicalStringify = (value: unknown): string => {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (value instanceof Date) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : canonicalStringify(item))).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalStringify(record[key])}`)
    .join(",")}}`;
};

/** Stable fingerprint for stale-read guards (web + API). */
export const fingerprintAgentRead = (read: ThreadRead): string => {
  const payload = {
    alternatives: read.alternatives ?? [],
    primary: read.primary,
    reasoning: read.reasoning,
    recommendation: read.recommendation,
    sourceInputMessageId: read.sourceInputMessageId,
    summary: read.summary,
    urgencyScore: read.urgencyScore,
  };
  return stableHash(canonicalStringify(payload));
};

export interface ActionExecutionResult {
  succeeded: Action[];
  failed: { action: Action; error: unknown } | null;
  rolledBack: Action[];
}

/**
 * True when `succeeded` refers to the same primary entry as `candidate`. Reply
 * drafts are edited at execution time (the human tweaks `draftMarkdown` before
 * accepting), so a succeeded reply won't deep-equal the stored read entry —
 * match replies by kind, everything else by value.
 */
const matchesReadEntry = (candidate: Action, succeeded: Action): boolean => {
  if (candidate.kind !== succeeded.kind) {
    return false;
  }
  if (candidate.kind === "reply") {
    return true;
  }
  return JSON.stringify(candidate) === JSON.stringify(succeeded);
};

/**
 * Computes the agent read to persist after a (possibly partial) execution.
 * Shared by API (human accept) and worker (autonomous) so post-execution state
 * can't drift between the two call paths.
 *
 * Returns null when nothing actionable remains; otherwise the read trimmed of
 * already-succeeded actions so a retry can't replay them (which would duplicate
 * non-idempotent side effects like replies).
 */
export const nextAgentReadAfterExecution = (
  read: ThreadRead,
  result: ActionExecutionResult
): ThreadRead | null => {
  if (!result.failed) {
    return null;
  }

  if (result.rolledBack.length > 0 && result.succeeded.length === 0) {
    return read;
  }

  // Consume one matching primary entry per success so duplicate entries aren't
  // all dropped for a single succeeded action.
  const remainingPrimary = [...read.primary];
  for (const succeeded of result.succeeded) {
    const idx = remainingPrimary.findIndex((action) =>
      matchesReadEntry(action, succeeded)
    );
    if (idx !== -1) {
      remainingPrimary.splice(idx, 1);
    }
  }

  if (remainingPrimary.length === 0) {
    return null;
  }

  return {
    ...read,
    // Once part of the bundle has actually run, its pick-one alternatives are
    // no longer alternatives to anything — choosing one now would stack a
    // second action on top of a completed one, not replace it. A pure rollback
    // (handled above) leaves them intact, because nothing ran.
    alternatives: [],
    primary: remainingPrimary,
  };
};

export type UrgencyTier = "red" | "orange" | "yellow";
export const urgencyTierFromScore = (score: number): UrgencyTier => {
  if (score >= 80) {
    return "red";
  }
  if (score >= 50) {
    return "orange";
  }
  return "yellow";
};

// --- InlineSuggestion -----------------------------------------------------

/**
 * One kind, one producer (ADR 0014) — which is what keeps `confidence` below
 * meaningful: only a classifier writes here, so only a classifier's score is
 * stored.
 */
export const inlineSuggestionActionSchema = z.discriminatedUnion("kind", [
  applyLabelActionSchema,
]);
export type InlineSuggestionAction = z.infer<
  typeof inlineSuggestionActionSchema
>;

export const inlineSuggestionSchema = z.object({
  action: inlineSuggestionActionSchema,
  confidence: z.number().min(0).max(1),
  createdAt: z.string(),
  dismissedAt: z.string().optional(),
  generator: z.string(),
  id: z.string(),
});
export type InlineSuggestion = z.infer<typeof inlineSuggestionSchema>;

export const inlineSuggestionsSchema = z.array(inlineSuggestionSchema);
export type InlineSuggestions = z.infer<typeof inlineSuggestionsSchema>;

// --- Read hints (evidence bag) --------------------------------------------

export const duplicateEvidenceSchema = z.object({
  score: z.number().min(0).max(1),
  shortDescription: z.string().optional(),
  threadId: z.string(),
  title: z.string(),
});
export type DuplicateEvidence = z.infer<typeof duplicateEvidenceSchema>;

export const relatedDocEvidenceItemSchema = z.object({
  docId: z.string(),
  score: z.number().min(0).max(1),
  title: z.string(),
  url: z.string().optional(),
});
export type RelatedDocEvidenceItem = z.infer<
  typeof relatedDocEvidenceItemSchema
>;

export const relatedDocsEvidenceSchema = z.object({
  docs: z.array(relatedDocEvidenceItemSchema),
});
export type RelatedDocsEvidence = z.infer<typeof relatedDocsEvidenceSchema>;

/**
 * A single eligible PR the pull-side `related_prs` hint (FRO-206) found similar
 * to the thread. `url` is what synthesis passes to read_pr / link_pr; `prId` is
 * the mirror row id so downstream can resolve the FrontDesk PR row.
 */
export const relatedPrEvidenceItemSchema = z.object({
  /** Provider-agnostic key `provider:owner/repo#number`. */
  externalKey: z.string(),
  number: z.number(),
  /** Mirror row id (`externalEntity.id`). */
  prId: z.string(),
  repoFullName: z.string(),
  score: z.number().min(0).max(1),
  title: z.string(),
  url: z.string(),
});
export type RelatedPrEvidenceItem = z.infer<typeof relatedPrEvidenceItemSchema>;

export const relatedPrsEvidenceSchema = z.object({
  prs: z.array(relatedPrEvidenceItemSchema),
});
export type RelatedPrsEvidence = z.infer<typeof relatedPrsEvidenceSchema>;

/**
 * A single [external issue](../../CONTEXT.md) the pull-side `related_issues`
 * hint found similar to the thread. There is no push-side counterpart: issues
 * are filed constantly and most have no waiting customer, so an `issue_matched`
 * trigger's noise profile would be far worse than `pr_matched`'s.
 *
 * `state` travels with the evidence on purpose. Unlike PRs, a *closed* issue is
 * eligible — often it is the most useful thing to link ("this was fixed in
 * #412") and the strongest reason not to file a new one — so synthesis decides
 * what the state means rather than the index deciding for it.
 */
export const relatedIssueEvidenceItemSchema = z.object({
  containerLabel: z.string().optional(),
  /** Provider-agnostic key `provider:owner/repo#number`. */
  externalKey: z.string(),
  /** Mirror row id (`externalEntity.id`). */
  issueId: z.string(),
  number: z.number(),
  repoFullName: z.string(),
  score: z.number().min(0).max(1),
  /** Upstream issue state ("open" | "closed"); never an eligibility filter. */
  state: z.string(),
  shortId: z.string().optional(),
  title: z.string(),
  url: z.string(),
});
export type RelatedIssueEvidenceItem = z.infer<
  typeof relatedIssueEvidenceItemSchema
>;

export const relatedIssuesEvidenceSchema = z.object({
  issues: z.array(relatedIssueEvidenceItemSchema),
});
export type RelatedIssuesEvidence = z.infer<typeof relatedIssuesEvidenceSchema>;

export interface HintSlot<E> {
  evidence: E | null;
  hash: string;
  computedAt: string;
}

export interface Hints {
  duplicate?: HintSlot<DuplicateEvidence>;
  related_docs?: HintSlot<RelatedDocsEvidence>;
  related_prs?: HintSlot<RelatedPrsEvidence>;
  related_issues?: HintSlot<RelatedIssuesEvidence>;
}

export const HINT_KINDS = [
  "duplicate",
  "related_docs",
  "related_prs",
  "related_issues",
] as const;
export type HintKind = (typeof HINT_KINDS)[number];
export const hintKindSchema = z.enum(HINT_KINDS);

const hintSlotSchema = <E extends z.ZodTypeAny>(evidence: E) =>
  z.object({
    computedAt: z.string(),
    evidence: evidence.nullable(),
    hash: z.string(),
  });

export const duplicateHintSlotSchema = hintSlotSchema(duplicateEvidenceSchema);
export const relatedDocsHintSlotSchema = hintSlotSchema(
  relatedDocsEvidenceSchema
);
export const relatedPrsHintSlotSchema = hintSlotSchema(
  relatedPrsEvidenceSchema
);
export const relatedIssuesHintSlotSchema = hintSlotSchema(
  relatedIssuesEvidenceSchema
);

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
 * Actions that stay inside the team's own tools (labels, status, duplicates,
 * issue and PR links) start at `auto`; each still passes its own evidence or
 * gate before it runs. The two that reach past the team start at `suggest`:
 * `reply` because the customer reads it, and `create_issue` because it adds
 * new work to the tracker. Both may still be raised to `auto`.
 */
export const DEFAULT_ACTION_AUTONOMY: Record<ActionKind, AutonomyLevel> = {
  apply_label: "auto",
  create_issue: "suggest",
  link_issue: "auto",
  link_pr: "auto",
  mark_duplicate: "auto",
  reply: "suggest",
  set_status: "auto",
};

export function getDefaultActionAutonomy(): Record<ActionKind, AutonomyLevel> {
  return { ...DEFAULT_ACTION_AUTONOMY };
}

/**
 * Kinds an org may raise all the way to `auto`. Reversible actions qualify by
 * construction (undo is a receipt away). Three non-reversible kinds also
 * qualify: `create_issue`, whose `auto` has a deterministic destination in the
 * org's default issue target; `link_pr`, whose only outside effect is a
 * back-reference comment on the team's own PR, and which synthesis proposes
 * only for a PR it verified with `read_pr`; and `reply`, which earns it only
 * through its [action gate](../../CONTEXT.md) — `auto` on reply means "auto
 * when grounded" (ADR 0013, which reverses the earlier cap on customer-facing
 * actions).
 *
 * `set_status` qualifies through `REVERSIBLE_ACTIONS` but is only *locally*
 * reversible; its gate is what earns it the finishing half, so `auto` on it
 * means "auto between live statuses, auto into a finished one when witnessed"
 * (ADR 0015).
 *
 * A future kind left out of this set stops at `suggest`.
 */
export const AUTO_CAPABLE_ACTIONS: ReadonlySet<ActionKind> = new Set([
  ...REVERSIBLE_ACTIONS,
  "create_issue",
  "link_pr",
  "reply",
]);

/**
 * [Action availability](../../CONTEXT.md): whether the org *can* perform an
 * action at all, resolved before synthesis runs so the prompt and the output
 * schema never offer a move that cannot execute. Distinct from autonomy, which
 * is whether the org has *permitted* the Agent — an unavailable action is not
 * "off", and folding the two together would both lose that distinction and
 * waste the read when the whole set is discarded.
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

export const actionAvailabilitySchema = z.object({
  create_issue: z.boolean(),
});

// --- Autonomous-action receipt metadata (undo path; unchanged) ------------

export const autonomousActionMetadataSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("apply_label"), labelId: z.string() }),
  z.object({ kind: z.literal("set_status"), previousStatus: z.number() }),
  z.object({
    kind: z.literal("mark_duplicate"),
    previousStatus: z.number(),
    relatedThreadId: z.string(),
    score: z.number().nullable(),
  }),
  z.object({ kind: z.literal("link_pr"), prId: z.string() }),
  z.object({
    kind: z.literal("link_issue"),
    /** The link the thread carried before, restored verbatim on undo (null
     * when the thread had no issue linked). */
    previousIssueId: z.string().nullable(),
  }),
  /**
   * The one receipt nothing can undo — a sent message cannot be recalled. It
   * carries the fingerprint of what the Agent last told this customer, which is
   * what the next run's reply gate compares against.
   */
  z.object({
    grounding: replyGroundingSchema,
    kind: z.literal("reply"),
    stateFingerprint: z.string(),
  }),
]);
export type AutonomousActionMetadata = z.infer<
  typeof autonomousActionMetadataSchema
>;

export function parseAutonomousActionMetadata(
  metadataStr: string | null
): AutonomousActionMetadata | null {
  if (!metadataStr) {
    return null;
  }
  try {
    return autonomousActionMetadataSchema.parse(JSON.parse(metadataStr));
  } catch {
    return null;
  }
}

// --- Trigger / queue --------------------------------------------------------

export const threadReadKindSchema = z.enum([
  "message",
  "pr_matched",
  "entity_finished",
  "supersede",
  "manual",
]);
export type ThreadReadKind = z.infer<typeof threadReadKindSchema>;

/**
 * Candidate PR pushed by a `pr_matched` trigger. This is a *fuzzy* push-side
 * similarity match (see ADR 0006) — synthesis treats it as a lead, not a
 * confirmed link. `prId` is the mirrored FrontDesk PR row id; `score` is the
 * cosine similarity of the match (0–1).
 */
export const prMatchCandidateSchema = z.object({
  prId: z.string(),
  score: z.number().min(0).max(1),
  title: z.string(),
  url: z.string(),
});
export type PrMatchCandidate = z.infer<typeof prMatchCandidateSchema>;

/** Authoritative linked entity that caused an `entity_finished` run. */
export const entityFinishedCandidateSchema = z.object({
  externalKey: z.string().min(1),
  type: z.enum(["issue", "pull_request"]),
  // Mirrors accept provider URLs as opaque strings. Queue validation must use
  // the same contract or one malformed upstream URL can suppress fan-out.
  url: z.string().min(1),
});
export type EntityFinishedCandidate = z.infer<
  typeof entityFinishedCandidateSchema
>;

/**
 * The trigger-context channel (ADR 0006): the cause of a pipeline run plus any
 * payload it pushed. Kept separate from `hints` so synthesis can distinguish a
 * push-side `pr_matched` candidate from a pull-side `related_prs` hint.
 */
export const threadReadTriggerSchema = z
  .object({
    entityFinished: entityFinishedCandidateSchema.optional(),
    kind: threadReadKindSchema,
    prMatched: prMatchCandidateSchema.optional(),
  })
  .superRefine((trigger, context) => {
    if (trigger.kind === "entity_finished" && !trigger.entityFinished) {
      context.addIssue({
        code: "custom",
        message: "entity_finished requires entityFinished",
        path: ["entityFinished"],
      });
    }
  });
export type ThreadReadTrigger = z.infer<typeof threadReadTriggerSchema>;

const canonicalThreadReadJobDataSchema = z.object({
  generation: z.number().int().positive().optional(),
  threadId: z.string(),
  triggers: z.array(threadReadTriggerSchema).min(1),
});

/**
 * Pre-generational payload retained for rolling deployments. The old enqueue
 * path could leave a `prMatched` candidate attached to a different winning
 * `kind`; normalization restores both causes instead of losing either one.
 */
export const legacyThreadReadJobDataSchema = z.object({
  kind: threadReadKindSchema,
  prMatched: prMatchCandidateSchema.optional(),
  generation: z.number().int().positive().optional(),
  threadId: z.string(),
});
export type LegacyThreadReadJobData = z.infer<
  typeof legacyThreadReadJobDataSchema
>;

const triggerIdentity = (trigger: ThreadReadTrigger): string =>
  trigger.kind === "pr_matched" && trigger.prMatched
    ? `pr_matched:${trigger.prMatched.prId}`
    : trigger.kind === "entity_finished" && trigger.entityFinished
      ? `entity_finished:${trigger.entityFinished.externalKey}`
      : trigger.kind;

/**
 * Merge causes without overwriting them. The first occurrence fixes arrival
 * position; a later trigger with the same identity replaces its payload so a
 * refreshed PR candidate carries the newest title, URL, and score.
 */
export const mergeThreadReadTriggers = (
  ...collections: readonly (readonly ThreadReadTrigger[])[]
): ThreadReadTrigger[] => {
  const merged: ThreadReadTrigger[] = [];
  const positions = new Map<string, number>();

  for (const trigger of collections.flat()) {
    const parsed = threadReadTriggerSchema.parse(trigger);
    const identity = triggerIdentity(parsed);
    const position = positions.get(identity);
    if (position === undefined) {
      positions.set(identity, merged.length);
      merged.push(parsed);
    } else {
      merged[position] = parsed;
    }
  }

  return merged;
};

const THREAD_READ_KIND_ORDER = new Map<ThreadReadKind, number>(
  threadReadKindSchema.options.map((kind, index) => [kind, index])
);

/** Stable order for hashes and equality checks; queue payload order stays FIFO. */
export const sortThreadReadTriggers = (
  triggers: readonly ThreadReadTrigger[]
): ThreadReadTrigger[] =>
  [...triggers].sort((left, right) => {
    const kindDelta =
      (THREAD_READ_KIND_ORDER.get(left.kind) ?? 0) -
      (THREAD_READ_KIND_ORDER.get(right.kind) ?? 0);
    if (kindDelta !== 0) {
      return kindDelta;
    }
    return triggerIdentity(left).localeCompare(triggerIdentity(right));
  });

export const normalizeThreadReadJobData = (
  input: unknown
): { generation?: number; threadId: string; triggers: ThreadReadTrigger[] } => {
  const canonical = canonicalThreadReadJobDataSchema.safeParse(input);
  if (canonical.success) {
    return {
      ...(canonical.data.generation === undefined
        ? {}
        : { generation: canonical.data.generation }),
      threadId: canonical.data.threadId,
      triggers: mergeThreadReadTriggers(canonical.data.triggers),
    };
  }

  const legacy = legacyThreadReadJobDataSchema.parse(input);
  // The pre-generational shape cannot carry authoritative entity evidence.
  // During a rolling deployment, degrade that incomplete cause to a manual
  // read instead of inventing a candidate or exhausting queue retries.
  const legacyKind = legacy.kind === "entity_finished" ? "manual" : legacy.kind;
  const triggers: ThreadReadTrigger[] = legacy.prMatched
    ? legacyKind === "pr_matched"
      ? [{ kind: "pr_matched", prMatched: legacy.prMatched }]
      : [
          { kind: legacyKind },
          { kind: "pr_matched", prMatched: legacy.prMatched },
        ]
    : [{ kind: legacyKind }];
  return {
    ...(legacy.generation === undefined
      ? {}
      : { generation: legacy.generation }),
    threadId: legacy.threadId,
    triggers: mergeThreadReadTriggers(triggers),
  };
};

export const threadReadJobDataSchema = z
  .union([canonicalThreadReadJobDataSchema, legacyThreadReadJobDataSchema])
  .transform(normalizeThreadReadJobData);
export type ThreadReadJobData = z.infer<typeof threadReadJobDataSchema>;

// --- PR embedding index (FRO-203) -----------------------------------------

/**
 * Contract for a `pr-index` job: the API enqueues one after every mirror write
 * that touches an [external pull request](../../CONTEXT.md); the worker embeds
 * it (title + body + head ref) and upserts it into the PR vector index with an
 * `eligible` flag (open, non-draft). This channel is **index-only** — it never
 * fans out `pr_matched` thread reads (that push path is separate).
 *
 * The worker derives eligibility itself from `state`/`draft` rather than
 * trusting a precomputed flag, so the mirror row stays the single source of
 * truth. A `deleted` job signals the mirror row was soft-deleted (issue/PR
 * removed or transferred out) and the vector should be dropped — it carries
 * only the identity fields, since none of the embed content is meaningful for a
 * delete.
 */
const prIndexIdentity = {
  /** Mirror row id (`externalEntity.id`); stored on the vector so a push-side
   * match can resolve it back to a `PrMatchCandidate.prId`. */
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
 * best link a thread can have. `state` rides along in the payload so synthesis
 * can weigh it; the index never filters on it.
 *
 * A `deleted` job signals the mirror row was soft-deleted (issue removed or
 * transferred out) and the vector should be dropped; it carries only the
 * identity fields, since no embed content is meaningful for a delete.
 */
const issueIndexIdentity = {
  /** Mirror row id (`externalEntity.id`), stored on the vector so a hit can be
   * resolved back to a `RelatedIssueEvidenceItem.issueId`. */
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

// --- PR push-side match (FRO-205) -----------------------------------------

/**
 * Contract for a `match-pr` job: GitHub webhooks enqueue one when an eligible
 * PR opens / reopens / is marked ready-for-review / is edited (not on
 * `synchronize`). The worker embeds the PR (title + body + head ref), searches
 * for similar Open / In-progress unlinked [threads](../../CONTEXT.md), and fans
 * out a `pr_matched` thread read per strong match (ADR 0006 trigger channel).
 *
 * This is the *push* side of PR↔thread discovery — distinct from the index-only
 * `pr-index` channel (FRO-203), which keeps the vector current but never fans
 * out reads. The worker re-derives eligibility from `state` / `draft` so a
 * stale enqueue for a since-closed / re-drafted PR is dropped.
 */
export const prMatchJobDataSchema = z.object({
  body: z.string().nullable(),
  /** Draft flag; a draft PR is never eligible. */
  draft: z.boolean().nullable(),
  /** Provider-agnostic key `provider:owner/repo#number`; the PR's identity. */
  externalKey: z.string(),
  headRef: z.string().nullable(),
  organizationId: z.string(),
  /** Upstream PR state ("open" | "closed"); drives eligibility. */
  state: z.string(),
  title: z.string(),
});
export type PrMatchJobData = z.infer<typeof prMatchJobDataSchema>;

// --- Status labels (kept) -------------------------------------------------

export const STATUS_LABELS: Record<number, string> = {
  [STATUS_OPEN]: "Open",
  [STATUS_IN_PROGRESS]: "In progress",
  [STATUS_DONE]: "Done",
  [STATUS_DUPLICATED]: "Duplicated",
};

export const PRIORITY_LABELS: Record<number, string> = {
  0: "No priority",
  1: "Low priority",
  2: "Medium priority",
  3: "High priority",
  4: "Urgent priority",
};
