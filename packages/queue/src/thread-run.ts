import type Redis from "ioredis";
import { z } from "zod";

import { addRunJob, createRunQueue } from "./run-queue";
import type { RunPriority, RunQueue } from "./run-queue";

export const THREAD_RUN_QUEUE = "thread-run";

/**
 * Carries only the thread: the run looks up which messages it has to cover, so
 * a job can be repeated, merged or retried without losing one.
 */
export const threadRunJobSchema = z.object({ threadId: z.string().min(1) });
export type ThreadRunJobData = z.infer<typeof threadRunJobSchema>;
export type ThreadRunQueue = RunQueue<ThreadRunJobData>;
export type ThreadRunPriority = RunPriority;

export const createThreadRunQueue = (connection: Redis): ThreadRunQueue =>
  createRunQueue(THREAD_RUN_QUEUE, connection);

export const addThreadRunJob = (
  queue: ThreadRunQueue,
  threadId: string,
  priority: ThreadRunPriority
): Promise<void> => addRunJob(queue, threadId, { threadId }, priority);
