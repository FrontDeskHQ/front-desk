import type { ServerDB } from "@live-state/sync/server";

import { accessDenied, authorize } from "../../lib/authorize";
import type { AuthorizeReq } from "../../lib/authorize";
import {
  loopActionInputSchema,
  requireLoopAction,
  runRejectLoopAction,
} from "../../lib/loop-actions";
import { runSaveDraft, saveDraftInputSchema } from "../../lib/loop-replies";
import { publicRoute } from "../factories";
import type { schema } from "../schema";

/** Only a signed-in member decides about an action. */
const requireMember = async (
  db: ServerDB<typeof schema>,
  req: AuthorizeReq & { input: { actionId: string } }
) => {
  const action = await requireLoopAction(db, req.input.actionId);
  authorize(req, {
    allowInternalApiKey: false,
    organizationId: action.organizationId,
  });
  const userId = req.context?.session?.userId;
  if (!userId) {
    throw accessDenied(req.context);
  }
  return { action, userId };
};

/** Decisions about what the Agent wants to do on a loop. People only. */
export default publicRoute.withProcedures(({ mutation }) => ({
  reject: mutation(loopActionInputSchema).handler(async ({ db, req }) => {
    const { action, userId } = await requireMember(db, req);
    const { updatedAt } = req.input;
    await runRejectLoopAction(db, action, { updatedAt, userId });
    return { success: true };
  }),
  saveDraft: mutation(saveDraftInputSchema).handler(async ({ db, req }) => {
    const { action, userId } = await requireMember(db, req);
    const { text } = req.input;
    await runSaveDraft(action.loopId, { actionId: action.id, text, userId });
    return { success: true };
  }),
}));
