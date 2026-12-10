import {
  fromStoredStatus,
  isFinishedStatus,
  isIssueAction,
  isReversible,
} from "@workspace/schemas/signals";
import type { Action } from "@workspace/schemas/signals";

import { errors } from "../errors";
import type {
  ActionHandlerRegistry,
  ExecutionContext,
  ExecutionResult,
} from "./types";

const partitionBundle = (bundle: Action[]) => {
  const reversibles: Action[] = [];
  const nonReversibles: Action[] = [];

  for (const action of bundle) {
    // mark_duplicate has compensation metadata, but it also finishes the
    // customer thread. Treat it as non-reversible for bundle ordering so the
    // customer reply persists first.
    if (isReversible(action) && action.kind !== "mark_duplicate") {
      reversibles.push(action);
    } else {
      nonReversibles.push(action);
    }
  }

  // If a bundle both tells the customer and finishes the thread, persist the
  // reply first. A failed reply must leave the thread live for retry/review;
  // a failed status update after a persisted reply is safe to retry alone.
  const finishesThread = (action: Action): boolean =>
    action.kind === "mark_duplicate" ||
    (action.kind === "set_status" &&
      isFinishedStatus(fromStoredStatus(action.status)));
  const finishingActions = nonReversibles.filter(finishesThread);
  const orderedNonReversibles = [
    ...nonReversibles.filter((action) => !finishesThread(action)),
    ...finishingActions,
  ];

  return { nonReversibles: orderedNonReversibles, reversibles };
};

const runSequential = async (
  actions: Action[],
  registry: ActionHandlerRegistry,
  ctx: ExecutionContext,
  phase: "reversible" | "non-reversible"
): Promise<ExecutionResult> => {
  const succeeded: Action[] = [];
  const appliedReversibles: Action[] = [];

  for (const action of actions) {
    const handler = registry[action.kind];
    try {
      await handler.apply(action, ctx);
      succeeded.push(action);
      if (phase === "reversible") {
        appliedReversibles.push(action);
      }
    } catch (error) {
      if (phase === "reversible") {
        const rolledBack: Action[] = [];
        for (const applied of [...appliedReversibles].toReversed()) {
          const rollbackHandler = registry[applied.kind];
          if (rollbackHandler.compensate) {
            try {
              await rollbackHandler.compensate(applied, ctx);
              rolledBack.push(applied);
            } catch (compensateError) {
              console.error(
                `Compensation failed for ${applied.kind} on thread ${ctx.threadId}:`,
                compensateError
              );
            }
          }
        }
        // Reversibles that were applied but not rolled back (compensation
        // failed, or no compensator exists) still took effect, so report them
        // as succeeded — otherwise the retry read keeps them and replays their
        // side effects.
        const stillApplied = appliedReversibles.filter(
          (applied) => !rolledBack.includes(applied)
        );
        return {
          failed: { action, error },
          rolledBack,
          succeeded: stillApplied,
        };
      }

      return {
        failed: { action, error },
        rolledBack: [],
        succeeded,
      };
    }
  }

  return {
    failed: null,
    rolledBack: [],
    succeeded,
  };
};

/**
 * Validates bundle-wide preconditions before any side effect runs, so a partial
 * failure mid-bundle can't leave a compound read half-applied (e.g. a paired
 * close/duplicate persisting without the reply it was coupled with).
 */
const assertBundleApplicable = (bundle: Action[]): void => {
  for (const action of bundle) {
    if (action.kind === "reply" && action.draftMarkdown.trim().length === 0) {
      throw errors.badRequest("REPLY_DRAFT_EMPTY", "The reply can't be empty");
    }
  }

  // A thread links a single issue, and `create_issue` already links what it
  // files. Pairing it with `link_issue` (or with a second create) would need the
  // created issue's id to flow from one executed step into the next — the
  // inter-step data flow ADR 0003's executor deliberately does not have.
  // Synthesis rejects these at validation; this is the last line of defense on
  // the accept path, where a human composes the bundle from the card.
  const issueActions = bundle.filter(isIssueAction);
  if (issueActions.length > 1) {
    throw errors.badRequest(
      "MULTIPLE_ISSUE_ACTIONS",
      "A signal can create or link at most one issue"
    );
  }
};

export const executeBundle = async (
  bundle: Action[],
  registry: ActionHandlerRegistry,
  ctx: ExecutionContext
): Promise<ExecutionResult> => {
  if (bundle.length === 0) {
    return { failed: null, rolledBack: [], succeeded: [] };
  }

  assertBundleApplicable(bundle);

  const { reversibles, nonReversibles } = partitionBundle(bundle);

  const reversibleResult = await runSequential(
    reversibles,
    registry,
    ctx,
    "reversible"
  );
  if (reversibleResult.failed) {
    return reversibleResult;
  }

  const nonReversibleResult = await runSequential(
    nonReversibles,
    registry,
    ctx,
    "non-reversible"
  );

  return {
    failed: nonReversibleResult.failed,
    rolledBack: nonReversibleResult.rolledBack,
    succeeded: [
      ...reversibleResult.succeeded,
      ...nonReversibleResult.succeeded,
    ],
  };
};
