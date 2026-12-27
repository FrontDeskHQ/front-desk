import type { ServerDB } from "@live-state/sync/server";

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
    req: AuthorizeReq & { input: { actionId: string } };
  }
) => {
  const action = await requireLoopAction(db, req.input);
  authorize(req, {
    allowInternalApiKey: false,
    organizationId: action.organizationId,
  });
  const userId = req.context?.session?.userId;
  if (!userId) {
    throw accessDenied(req.context);
  }
  return runDecideLoopAction(action, { decision, userId });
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
