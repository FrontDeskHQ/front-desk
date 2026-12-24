import type Redis from "ioredis";
import { z } from "zod";

import { addRunJob, createRunQueue } from "./run-queue";
import type { RunQueue } from "./run-queue";

export const LOOP_RUN_QUEUE = "loop-run";

/** Carries only the loop: the run claims the loop's waiting events itself. */
export const loopRunJobSchema = z.object({ loopId: z.string().min(1) });
export type LoopRunJobData = z.infer<typeof loopRunJobSchema>;
export type LoopRunQueue = RunQueue<LoopRunJobData>;

export const createLoopRunQueue = (connection: Redis): LoopRunQueue =>
  createRunQueue(LOOP_RUN_QUEUE, connection);

export const addLoopRunJob = (
  queue: LoopRunQueue,
  loopId: string,
  priority: "live" | "sweep"
): Promise<void> => addRunJob(queue, loopId, { loopId }, priority);
