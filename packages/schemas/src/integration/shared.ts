import { z } from "zod";

/**
 * Progress of one "Import threads" run, stored on `threadImportRun.status`.
 *
 * `done` is the only terminal state. Its counts describe the run; the
 * UI derives "Partial result", "No eligible threads found" and "Import
 * limit reached" from them. It deliberately has no "synced" meaning: a finished
 * import says nothing about whether FrontDesk has read the threads yet.
 */
export const threadImportStatusSchema = z.discriminatedUnion("state", [
  z.object({
    startedAt: z.string(),
    state: z.literal("finding"),
  }),
  z.object({
    failed: z.number().int().nonnegative(),
    imported: z.number().int().nonnegative(),
    startedAt: z.string(),
    state: z.literal("importing"),
    /** Most threads this run can import: what is left of the workspace's
     * limit. `null` only on runs stored before every workspace had a limit. */
    total: z.number().int().nonnegative().nullable(),
  }),
  z.object({
    /** The thread limit ran out before every eligible thread was imported. */
    exhausted: z.boolean(),
    failed: z.number().int().nonnegative(),
    finishedAt: z.string(),
    imported: z.number().int().nonnegative(),
    startedAt: z.string(),
    state: z.literal("done"),
  }),
]);

export type ThreadImportStatus = z.infer<typeof threadImportStatusSchema>;

/**
 * Import limit for every workspace: threads that started in the last
 * {@link THREAD_IMPORT_WINDOW_MONTHS} months, up to {@link THREAD_IMPORT_LIMIT}
 * imported threads in total, whichever runs out first.
 */
export const THREAD_IMPORT_LIMIT = 1000;
export const THREAD_IMPORT_WINDOW_MONTHS = 6;

/** Oldest start date a thread may have to be imported at `now`. */
export const threadImportCutoff = (now: Date): Date => {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - THREAD_IMPORT_WINDOW_MONTHS);
  return cutoff;
};
