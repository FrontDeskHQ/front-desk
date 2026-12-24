import { api } from "../lib/api";
import type { Loop } from "./build-snapshot";

export type LinkedWork = Loop["linkedWork"][number] & {
  /** How finished work ended, when its provider could tell. */
  outcome: string | null;
};

const outcomeOf = async (
  externalKey: string,
  organizationId: string
): Promise<string | null> => {
  const read = await api.query.externalEntity.readOutcome({
    externalKey,
    organizationId,
  });
  return read.status === "ok" ? read.result.outcome : null;
};

/**
 * The loop's linked issues and pull requests. A closed issue can be fixed,
 * declined or a duplicate, and only its provider knows which.
 */
export const readLinkedWork = (loop: Loop): Promise<LinkedWork[]> =>
  Promise.all(
    loop.linkedWork.map(async (work) => ({
      ...work,
      outcome:
        work.closedAt === null
          ? null
          : await outcomeOf(work.externalKey, loop.organizationId),
    }))
  );
