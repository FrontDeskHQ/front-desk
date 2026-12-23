import { z } from "zod";

import { requireInternalApiKey } from "../../lib/authorize";
import {
  nextThreadRunInputSchema,
  runListUncoveredThreads,
  runNextThreadRun,
  runSaveThreadRun,
  saveThreadRunInputSchema,
} from "../../lib/thread-runs";
import { publicRoute } from "../factories";

/** Run records of the thread pipeline. Used by apps/loop-engine only. */
export default publicRoute.withProcedures(({ mutation, query }) => ({
  next: query(nextThreadRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runNextThreadRun(db, req.input);
  }),
  save: mutation(saveThreadRunInputSchema).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runSaveThreadRun(db, req.input);
  }),
  uncoveredThreads: query(z.object({})).handler(({ db, req }) => {
    requireInternalApiKey(req.context);
    return runListUncoveredThreads(db);
  }),
}));
