import { requireInternalApiKey } from "../../lib/authorize";
import {
  loopsOfConcernsInputSchema,
  readLoopInputSchema,
  runLoopsOfConcerns,
  runReadLoop,
} from "../../lib/loops";
import { publicRoute } from "../factories";

export default publicRoute.withProcedures(({ query }) => ({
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
