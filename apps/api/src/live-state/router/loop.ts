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
} from "../../lib/loop-interventions";
import {
  loopsOfConcernsInputSchema,
  readLoopInputSchema,
  runLoopsOfConcerns,
  runReadLoop,
} from "../../lib/loops";
import { publicRoute } from "../factories";
import type { schema } from "../schema";

/** Only a signed-in member acts on a loop. Returns who. */
const requireMember = async (
  db: ServerDB<typeof schema>,
  req: AuthorizeReq & { input: { loopId: string } }
): Promise<string> => {
  const { organizationId } = await requireLoop(db, req.input.loopId);
  authorize(req, { allowInternalApiKey: false, organizationId });
  const userId = req.context?.session?.userId;
  if (!userId) {
    throw accessDenied(req.context);
  }
  return userId;
};

export default publicRoute.withProcedures(({ mutation, query }) => ({
  assign: mutation(assignLoopInputSchema).handler(async ({ db, req }) => {
    const userId = await requireMember(db, req);
    await runAssignLoop(db, req.input, userId);
    return { success: true };
  }),
  /** Loop candidates for the thread pipeline. Used by apps/loop-engine only. */
  ofConcerns: query(loopsOfConcernsInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runLoopsOfConcerns(db, req.input);
  }),
  /** Everything a loop run looks at. Used by apps/loop-engine only. */
  read: query(readLoopInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runReadLoop(db, req.input);
  }),
}));
