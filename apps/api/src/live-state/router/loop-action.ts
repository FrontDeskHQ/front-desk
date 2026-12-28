import type { ServerDB } from "@live-state/sync/server";
import type { z } from "zod";

import { accessDenied, authorize } from "../../lib/authorize";
import type { AuthorizeReq } from "../../lib/authorize";
import {
  loopActionInputSchema,
  requireLoopAction,
  runDecideLoopAction,
} from "../../lib/loop-actions";
import { publicRoute } from "../factories";
import type { schema } from "../schema";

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
  const { actionId, updatedAt } = req.input;
  const action = await requireLoopAction(db, actionId);
  authorize(req, {
    allowInternalApiKey: false,
    organizationId: action.organizationId,
  });
  const userId = req.context?.session?.userId;
  if (!userId) {
    throw accessDenied(req.context);
  }
  return runDecideLoopAction(db, action, { decision, updatedAt, userId });
};

/** Decisions about what the Agent wants to change on a loop. People only. */
export default publicRoute.withProcedures(({ mutation }) => ({
  accept: mutation(loopActionInputSchema).handler((call) =>
    decide("accept", call)
  ),
  reject: mutation(loopActionInputSchema).handler((call) =>
    decide("reject", call)
  ),
}));
