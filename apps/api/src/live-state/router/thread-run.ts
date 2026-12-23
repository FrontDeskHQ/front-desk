import { z } from "zod";

import { requireInternalApiKey } from "../../lib/authorize";
import {
  completeThreadRunInputSchema,
  failThreadRunInputSchema,
  runCompleteThreadRun,
  runFailThreadRun,
  runRecoverThreadRuns,
  runStartThreadRun,
  startThreadRunInputSchema,
} from "../../lib/thread-runs";
import { publicRoute } from "../factories";

/** Run records of the thread pipeline. Written by apps/loop-engine only. */
export default publicRoute.withProcedures(({ mutation }) => ({
  complete: mutation(completeThreadRunInputSchema).handler(({ req }) => {
    requireInternalApiKey(req.context);
    return runCompleteThreadRun(req.input);
  }),
  fail: mutation(failThreadRunInputSchema).handler(({ req }) => {
    requireInternalApiKey(req.context);
    return runFailThreadRun(req.input);
  }),
  recover: mutation(z.object({})).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runRecoverThreadRuns(db);
  }),
  start: mutation(startThreadRunInputSchema).handler(({ req }) => {
    requireInternalApiKey(req.context);
    return runStartThreadRun(req.input);
  }),
}));
