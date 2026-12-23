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
  complete: mutation(completeThreadRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runCompleteThreadRun(db, req.input);
  }),
  fail: mutation(failThreadRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runFailThreadRun(db, req.input);
  }),
  recover: mutation(z.object({})).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runRecoverThreadRuns(db);
  }),
  start: mutation(startThreadRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runStartThreadRun(db, req.input);
  }),
}));
