import { defineHooks } from "@live-state/sync/server";
import {
  isFrontDeskOriginated,
  isOutbound,
} from "@workspace/schemas/message-roles";

import { areWorkerJobsEnabled } from "../lib/feature-flag";
import { isOrganizationMember } from "../lib/organization-membership";
import { enqueueThreadRead, enqueueThreadRun } from "../lib/queue";
import { schema } from "./schema";

export const liveStateHooks = defineHooks<typeof schema>({
  message: {
    afterInsert: ({ db, value }) => {
      // Every message causes a thread run, whoever wrote it. An import stores a
      // whole thread and queues its one run itself.
      if (!value.isBackfill) {
        enqueueThreadRun(value.threadId).catch((error) => {
          console.error(
            `Failed to queue a run for message ${value.id} on thread ${value.threadId}`,
            error
          );
        });
      }

      (async () => {
        try {
          // A message FrontDesk itself composed enqueues nothing at all: it
          // cannot cause a run (the Agent must not read its own output as
          // evidence), and it must not supersede either — the read that
          // produced it is still carrying the sibling actions a human has to
          // approve, and clearing it would delete them (ADR 0017, amended).
          // Both paths clear their own read when they mean to.
          if (isFrontDeskOriginated(value.origin)) {
            return;
          }

          // Historical messages never trigger a read one by one: an import
          // stores a whole thread and enqueues its single read itself.
          if (value.isBackfill) {
            return;
          }

          // Only an inbound message causes a run (ADR 0017). A teammate's
          // reply typed by hand clears the standing read instead.
          //
          // A lookup that fails counts as inbound, matching what ADR 0017 does
          // with an author it cannot place: a redundant read is visible and
          // self-limiting, a trigger dropped on a transient error is neither.
          let outbound = false;
          let organizationId: string | undefined;
          try {
            // Hooks receive the raw storage handle, not the `db.<collection>`
            // proxy the ServerDB type advertises, so the collection accessors
            // are undefined here — findOne/find are what actually exist.
            const thread = await db.findOne(schema.thread, value.threadId);
            if (thread) {
              organizationId = thread.organizationId;
              const author = value.authorId
                ? await db.findOne(schema.author, value.authorId)
                : undefined;
              outbound = isOutbound({
                isOrganizationMember: await isOrganizationMember(
                  db,
                  thread.organizationId,
                  author?.userId
                ),
              });
            } else {
              // Not necessarily a missing thread: the ingest path inserts the
              // thread and its first message in one transaction, and this hook
              // body is detached from it, so a new thread's own first message
              // can land here. Enqueue anyway — the worker skips a thread it
              // cannot hydrate, which is cheaper than losing that message's
              // trigger. Logged at info because it is expected traffic, not a
              // fault: only a sustained rate is worth reading anything into.
              console.info(
                `Thread ${value.threadId} not yet visible while classifying message ${value.id}; treating it as inbound`
              );
              if (value.authorId) {
                const author = await db.findOne(schema.author, value.authorId);
                organizationId = author?.organizationId ?? undefined;
              }
            }
          } catch (error) {
            console.error(
              `Failed to classify message ${value.id}; treating it as inbound`,
              error
            );
          }

          const result = await enqueueThreadRead(value.threadId, {
            kind: outbound ? "supersede" : "message",
            ...(organizationId ? { organizationId } : {}),
            priority: "high",
          });

          if (
            result.reason === "queue_unavailable" &&
            (organizationId === undefined ||
              areWorkerJobsEnabled(organizationId))
          ) {
            const outcome =
              result.disposition === "buffered"
                ? "buffered durably and awaiting recovery"
                : "skipping enqueue";
            console.warn(
              `Thread-read queue unavailable; ${outcome} for thread ${value.threadId}`
            );
          }
        } catch (error) {
          console.error(
            `Unhandled error in afterInsert thread-read enqueue for message ${value.id}`,
            error
          );
        }
      })();
    },
  },
});
