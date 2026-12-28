import type { ServerDB } from "@live-state/sync/server";

import {
  accessDenied,
  authorize,
  requireInternalApiKey,
} from "../../lib/authorize";
import type { AuthorizeReq } from "../../lib/authorize";
import {
  assignLoopInputSchema,
  requireLoop,
  runAssignLoop,
  runMarkNotNeeded,
  runSnoozeLoop,
  runUndo,
  snoozeLoopInputSchema,
  undoInputSchema,
} from "../../lib/loop-interventions";
import {
  loopIdInputSchema,
  runCancelSend,
  runListOverdueSends,
  runSendDueReplies,
  runSendReplies,
  sendRepliesInputSchema,
} from "../../lib/loop-replies";
import {
  loopsOfConcernsInputSchema,
  readLoopInputSchema,
  runLoopsOfConcerns,
  runReadLoop,
  saveLoopCardInputSchema,
} from "../../lib/loops";
import { publicRoute } from "../factories";
import type { schema } from "../schema";

/** Only a signed-in member acts on a loop. */
const requireMember = async (
  db: ServerDB<typeof schema>,
  req: AuthorizeReq & { input: { loopId: string } }
): Promise<{
  loop: { loopId: string; organizationId: string };
  userId: string;
}> => {
  const { loopId } = req.input;
  const { organizationId } = await requireLoop(db, loopId);
  authorize(req, { allowInternalApiKey: false, organizationId });
  const userId = req.context?.session?.userId;
  if (!userId) {
    throw accessDenied(req.context);
  }
  return { loop: { loopId, organizationId }, userId };
};

export default publicRoute.withProcedures(({ mutation, query }) => ({
  assign: mutation(assignLoopInputSchema).handler(async ({ db, req }) => {
    const { loop, userId } = await requireMember(db, req);
    const { ownerUserId } = req.input;
    await runAssignLoop(db, loop, { ownerUserId, userId });
    return { success: true };
  }),
  cancelSend: mutation(loopIdInputSchema).handler(async ({ db, req }) => {
    const { loop } = await requireMember(db, req);
    await runCancelSend(loop.loopId);
    return { success: true };
  }),
  markNotNeeded: mutation(loopIdInputSchema).handler(async ({ db, req }) => {
    const { loop, userId } = await requireMember(db, req);
    await runMarkNotNeeded(loop, userId);
    return { success: true };
  }),
  /** Loop candidates for the thread pipeline. Used by apps/loop-engine only. */
  ofConcerns: query(loopsOfConcernsInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runLoopsOfConcerns(db, req.input);
  }),
  /** Used by apps/loop-engine only. */
  overdueSends: query().handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runListOverdueSends(db);
  }),
  /** Everything a loop run looks at. Used by apps/loop-engine only. */
  read: query(readLoopInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runReadLoop(db, req.input);
  }),
  /** Used by apps/loop-engine only. */
  saveCard: mutation(saveLoopCardInputSchema).handler(async ({ db, req }) => {
    requireInternalApiKey(req.context);
    const { card, loopId } = req.input;
    await db.loop.update(loopId, { card });
    return { success: true };
  }),
  send: mutation(sendRepliesInputSchema).handler(async ({ db, req }) => {
    const { loop, userId } = await requireMember(db, req);
    return runSendReplies(db, loop, { replies: req.input.replies, userId });
  }),
  /** Used by apps/loop-engine only. */
  sendDue: mutation(loopIdInputSchema).handler(async ({ db, req }) => {
    requireInternalApiKey(req.context);
    const { loopId } = req.input;
    const { organizationId } = await requireLoop(db, loopId);
    return runSendDueReplies(db, { loopId, organizationId });
  }),
  snooze: mutation(snoozeLoopInputSchema).handler(async ({ db, req }) => {
    const { loop, userId } = await requireMember(db, req);
    await runSnoozeLoop(loop, { until: req.input.until, userId });
    return { success: true };
  }),
  undo: mutation(undoInputSchema).handler(async ({ db, req }) => {
    const { loop, userId } = await requireMember(db, req);
    await runUndo(loop, { entryId: req.input.entryId, userId });
    return { success: true };
  }),
}));
