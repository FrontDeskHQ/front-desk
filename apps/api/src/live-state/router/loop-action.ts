import type { ServerDB } from "@live-state/sync/server";
import type { z } from "zod";

import { accessDenied, authorize } from "../../lib/authorize";
import type { AuthorizeReq } from "../../lib/authorize";
import {
  loopActionInputSchema,
  requireLoopAction,
  runDecideLoopAction,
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

const decide = async (
  decision: "accept" | "reject",
  {
    db,
    req,
  }: {
    db: ServerDB<typeof schema>;
    req: AuthorizeReq & { input: z.infer<typeof loopActionInputSchema> };
  }
) => {
  const { action, userId } = await requireMember(db, req);
  const { updatedAt } = req.input;
  return runDecideLoopAction(db, action, { decision, updatedAt, userId });
};

/** Decisions about what the Agent wants to do on a loop. People only. */
export default publicRoute.withProcedures(({ mutation }) => ({
  /** Not for replies: `loop.send` sends those. */
  accept: mutation(loopActionInputSchema).handler((call) =>
    decide("accept", call)
  ),
  reject: mutation(loopActionInputSchema).handler((call) =>
    decide("reject", call)
  ),
  saveDraft: mutation(saveDraftInputSchema).handler(async ({ db, req }) => {
    const { action, userId } = await requireMember(db, req);
    const { text } = req.input;
    await runSaveDraft(action.loopId, { actionId: action.id, text, userId });
    return { success: true };
  }),
}));
