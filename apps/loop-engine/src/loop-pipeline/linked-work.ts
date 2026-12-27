import { api } from "../lib/api";
import type { Loop } from "./describe-loop";

export type LinkedWork = Loop["linkedWork"][number] & {
  /** How finished work ended, when its provider could tell. */
  outcome: string | null;
  /** The issue its provider says it is a duplicate of. */
  replacedBy: { outcome: string; state: string; title: string } | null;
};

/** Whether it finished by doing the work. A duplicate counts as its successor. */
export const isDelivered = ({
  outcome,
  replacedBy,
  state,
}: LinkedWork): boolean =>
  state === "merged" || (replacedBy?.outcome ?? outcome) === "delivered";

const outcomeOf = async (
  externalKey: string,
  organizationId: string
): Promise<Pick<LinkedWork, "outcome" | "replacedBy">> => {
  const read = await api.query.externalEntity.readOutcome({
    externalKey,
    organizationId,
  });
  if (read.status !== "ok") {
    return { outcome: null, replacedBy: null };
  }
  const { outcome, successor } = read.result;
  return {
    outcome,
    replacedBy: successor && {
      outcome: successor.outcome,
      state: successor.state,
      title: successor.title,
    },
  };
};

/**
 * The loop's linked issues and pull requests. A closed issue can be fixed,
 * declined or a duplicate, and only its provider knows which.
 */
export const readLinkedWork = (loop: Loop): Promise<LinkedWork[]> =>
  Promise.all(
    loop.linkedWork.map(async (work) => ({
      ...work,
      ...(work.closedAt === null
        ? { outcome: null, replacedBy: null }
        : await outcomeOf(work.externalKey, loop.organizationId)),
    }))
  );
