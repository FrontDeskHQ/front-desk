import { z } from "zod";

import { requireInternalApiKey } from "../../lib/authorize";
import {
  finishLoopRunInputSchema,
  runFinishLoopRun,
  runListStalledLoops,
  runStartLoopRun,
  startLoopRunInputSchema,
} from "../../lib/loop-runs";
import { publicRoute } from "../factories";

/** Run records of the loop pipeline. Used by apps/loop-engine only. */
export default publicRoute.withProcedures(({ mutation, query }) => ({
  finish: mutation(finishLoopRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runFinishLoopRun(db, req.input);
  }),
  stalledLoops: query(z.object({})).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runListStalledLoops(db);
  }),
  start: mutation(startLoopRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runStartLoopRun(db, req.input);
  }),
}));
