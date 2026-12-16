import {
  fromStoredStatus,
  parseAutonomousActionMetadata,
  REVERSIBLE_ACTIONS,
  STATUS_LABELS,
  syncsUpstream,
} from "@workspace/schemas/signals";
import type {
  ActionKind,
  AutonomousActionMetadata,
} from "@workspace/schemas/signals";
import { ulid } from "ulid";
import z from "zod";

import {
  authorize,
  getWorkspaceActor,
  requireInternalApiKey,
} from "../../lib/authorize";
import {
  recordAutonomousActionInputSchema,
  runRecordAutonomousAction,
} from "../../lib/autonomous-action-mutations";
import { syncLinkedIssueState } from "../../lib/capability-dispatch";
import { errors } from "../../lib/errors";
import { runRecordActivity } from "../../lib/update-mutations";
import { privateRoute } from "../factories";

export default privateRoute.withProcedures(({ mutation, query }) => ({
  clearFake: mutation(z.object({ organizationId: z.string() })).handler(
    async ({ req, db }) => {
      if (process.env.NODE_ENV === "production") {
        throw errors.devOnly();
      }
      authorize(req, { organizationId: req.input.organizationId });

      const now = new Date();
      const rows = await db.autonomousAction
        .where({ organizationId: req.input.organizationId, undoneAt: null })
        .get();
      for (const row of rows) {
        await db.autonomousAction.update(row.id, { undoneAt: now });
      }
      return { cleared: rows.length };
    }
  ),
  /**
   * The newest autonomous-reply receipt on a thread, or null. Feeds the reply
   * [action gate](../../../../worker/src/pipeline/core/action-gates.ts)'s
   * consecutive-reply invariant, which needs to know what state the Agent last
   * reported here. Internal (worker) use only.
   */
  latestReplyForThread: query(
    z.object({
      organizationId: z.string(),
      threadId: z.string(),
    })
  ).handler(async ({ req, db }) => {
    requireInternalApiKey(req.context);

    // Ordered and limited in the query, not in memory: a long-running thread
    // accumulates a receipt per auto-reply, and every gate evaluation would
    // otherwise load and sort all of them to read one row.
    const rows = await db.autonomousAction
      .where({
        entityId: req.input.threadId,
        organizationId: req.input.organizationId,
        signalType: "reply",
        undoneAt: null,
      })
      .orderBy("appliedAt", "desc")
      .limit(1)
      .get();

    return rows[0] ?? null;
  }),
  record: mutation(recordAutonomousActionInputSchema).handler(
    async ({ req, db }) => {
      // Receipts are written by the worker only — never by user sessions or
      // public API keys, otherwise a teammate could forge "FrontDesk handled
      // X" entries that show up in the leverage report.
      requireInternalApiKey(req.context);

      return runRecordAutonomousAction(db, req.input);
    }
  ),
  seedFake: mutation(
    z.object({
      organizationId: z.string(),
      count: z.number().min(1).max(50).default(8),
    })
  ).handler(async ({ req, db }) => {
    if (process.env.NODE_ENV === "production") {
      throw errors.devOnly();
    }
    authorize(req, { organizationId: req.input.organizationId });

    const kinds: ActionKind[] = [
      "apply_label",
      "mark_duplicate",
      "link_pr",
      "set_status",
    ];
    const now = Date.now();
    const rows = [];
    for (let i = 0; i < req.input.count; i++) {
      // Explicit literal fallback: `kinds[0]` is itself an indexed access, so
      // under noUncheckedIndexedAccess it leaves `actionKind` possibly undefined.
      const actionKind: ActionKind =
        kinds[Math.floor(Math.random() * kinds.length)] ?? "apply_label";
      const appliedAt = new Date(
        now - Math.floor(Math.random() * 24 * 60 * 60 * 1000)
      );
      const metadata: AutonomousActionMetadata | null =
        actionKind === "apply_label"
          ? {
              kind: "apply_label",
              labelId: `fake-label-${ulid().toLowerCase()}`,
            }
          : actionKind === "link_pr"
            ? { kind: "link_pr", prId: `fake-pr-${ulid().toLowerCase()}` }
            : actionKind === "mark_duplicate"
              ? {
                  kind: "mark_duplicate",
                  relatedThreadId: `fake-thread-${ulid().toLowerCase()}`,
                  score: Math.random(),
                  previousStatus: 0,
                }
              : actionKind === "set_status"
                ? { kind: "set_status", previousStatus: 0 }
                : null;
      const row = await db.autonomousAction.insert({
        id: ulid().toLowerCase(),
        organizationId: req.input.organizationId,
        signalType: actionKind,
        entityId: `fake-${ulid().toLowerCase()}`,
        appliedAt,
        undoneAt: null,
        metadataStr: metadata ? JSON.stringify(metadata) : null,
      });
      rows.push(row);
    }
    return { inserted: rows.length };
  }),
  undo: mutation(
    z.object({
      id: z.string(),
      organizationId: z.string(),
    })
  ).handler(async ({ req, db }) => {
    // Authorize against the caller-supplied org *before* loading the row so
    // a guessed id can't be probed across tenants.
    authorize(req, {
      organizationId: req.input.organizationId,
    });

    const rows = await db.autonomousAction
      .where({
        id: req.input.id,
        organizationId: req.input.organizationId,
      })
      .get();
    const row = rows[0];
    if (!row) throw errors.notFound("autonomous action");
    if (row.undoneAt) return row;

    const metadata = parseAutonomousActionMetadata(row.metadataStr);
    if (!metadata) throw new Error("AUTONOMOUS_ACTION_METADATA_INVALID");
    // A reply receipt would otherwise fall through every branch below and still
    // be stamped `undoneAt`, claiming a retraction that never happened — and
    // taking the gate's record of what we last told this customer with it.
    if (!REVERSIBLE_ACTIONS.has(metadata.kind)) {
      throw errors.preconditionFailed(
        "AUTONOMOUS_ACTION_NOT_UNDOABLE",
        "This action can't be undone"
      );
    }
    const threadId = row.entityId;
    const now = new Date();

    let activityType: string | null = null;
    let activityMetadata: Record<string, unknown> = {
      source: "autonomous_undo",
    };

    if (metadata?.kind === "apply_label") {
      const tls = await db.threadLabel
        .where({ threadId, labelId: metadata.labelId })
        .get();
      const tl = tls[0];
      if (tl?.enabled) {
        await db.threadLabel.update(tl.id, { enabled: false });
      }
      const labels = await db.label.where({ id: metadata.labelId }).get();
      activityType = "label_changed";
      activityMetadata = {
        action: "removed",
        labelId: metadata.labelId,
        labelName: labels[0]?.name ?? null,
        source: "autonomous_undo",
      };
    } else if (metadata?.kind === "link_pr") {
      const threads = await db.thread
        .where({ id: threadId, organizationId: req.input.organizationId })
        .get();
      const oldPrId = threads[0]?.externalPrId ?? null;
      await db.thread.update(threadId, { externalPrId: null });
      activityType = "pr_changed";
      activityMetadata = {
        oldPrId,
        newPrId: null,
        oldPrLabel: oldPrId ? "linked PR" : null,
        newPrLabel: null,
        source: "autonomous_undo",
      };
    } else if (metadata?.kind === "link_issue") {
      const threads = await db.thread
        .where({ id: threadId, organizationId: req.input.organizationId })
        .get();
      const oldIssueId = threads[0]?.externalIssueId ?? null;
      // Restore the link the thread carried before, not null: the Agent may
      // have redirected an existing link rather than created the first one.
      await db.thread.update(threadId, {
        externalIssueId: metadata.previousIssueId,
      });
      activityType = "issue_changed";
      activityMetadata = {
        oldIssueId,
        newIssueId: metadata.previousIssueId,
        oldIssueLabel: oldIssueId ? "linked issue" : null,
        newIssueLabel: metadata.previousIssueId ? "linked issue" : null,
        source: "autonomous_undo",
      };
    } else if (metadata?.kind === "mark_duplicate") {
      await db.thread.update(threadId, {
        status: fromStoredStatus(metadata.previousStatus),
      });
      activityType = "marked_duplicate";
      activityMetadata = {
        duplicateOfThreadId: metadata.relatedThreadId,
        source: "autonomous_undo",
      };
    } else if (metadata?.kind === "set_status") {
      // Receipts written before FRO-228 may hold the retired Closed value.
      const previousStatus = fromStoredStatus(metadata.previousStatus);
      const threads = await db.thread
        .where({ id: threadId, organizationId: req.input.organizationId })
        .get();
      const current = threads[0];
      await db.thread.update(threadId, { status: previousStatus });

      // The one place un-finishing reaches upstream (ADR 0015). Ordinary
      // un-finishing never reopens an issue — a customer writing back is not
      // evidence the work regressed — but undo is FrontDesk retracting a write
      // it made, so it has to put the other system back as it found it.
      const undoingAFinish =
        syncsUpstream(current?.status ?? previousStatus) &&
        !syncsUpstream(previousStatus);
      if (current?.externalIssueId && undoingAFinish) {
        await syncLinkedIssueState(db, {
          closed: false,
          externalIssueId: current.externalIssueId,
          organizationId: req.input.organizationId,
        });
      }

      activityType = "status_changed";
      activityMetadata = {
        newStatus: previousStatus,
        newStatusLabel: STATUS_LABELS[previousStatus] ?? null,
        source: "autonomous_undo",
      };
    }

    if (activityType) {
      const actor = getWorkspaceActor(req);
      await runRecordActivity(db, {
        threadId,
        organizationId: req.input.organizationId,
        userId: actor.userId,
        type: activityType,
        metadata: activityMetadata,
        createdAt: now,
      });
    }

    return db.autonomousAction.update(row.id, { undoneAt: now });
  }),
}));
