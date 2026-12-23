import { z } from "zod";

export const loopResolutionSchema = z.enum([
  "unresolved",
  "answered",
  "delivered",
  "declined",
  "withdrawn",
  "went_quiet",
]);
export type LoopResolution = z.infer<typeof loopResolutionSchema>;

export const concernStateSchema = z.enum(["owed", "current", "withdrawn"]);
export type ConcernState = z.infer<typeof concernStateSchema>;
