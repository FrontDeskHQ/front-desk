import type { ConcernChange, ConcernPlacement } from "@workspace/schemas/loops";

import type { IndexedConcern } from "../lib/concern-index";
import { embedGists } from "../lib/model";
import { placeConcern } from "./place-concern";
import type { LoopCandidate } from "./place-concern";
import { readConcerns } from "./read-concerns";
import type { ConcernReading, ThreadSnapshot } from "./read-concerns";

export interface ThreadWork {
  concernChanges: ConcernChange[];
  placements: ConcernPlacement[];
  rejected: ConcernReading["rejected"];
  /** Concerns whose gist is new or changed. */
  toIndex: IndexedConcern[];
}

/**
 * Everything the thread pipeline decides, without writing any of it: which
 * concerns are on the thread, how they stand, and which loop each new one is in.
 */
export const workThread = async (
  thread: ThreadSnapshot,
  findLoops: (
    vector: number[],
    thread: ThreadSnapshot
  ) => Promise<LoopCandidate[]>
): Promise<ThreadWork> => {
  const { changes, newConcerns, rejected } = await readConcerns(thread);
  const changeOf = new Map(changes.map((change) => [change.concernId, change]));
  const threadNow = {
    ...thread,
    concerns: thread.concerns.map((concern) => ({
      ...concern,
      ...changeOf.get(concern.id),
    })),
  };

  // Ids come from the run, so doing a run again gives the same ones.
  const added = await embedGists(
    newConcerns.map((concern, index) => ({
      ...concern,
      concernId: `${thread.threadId}:${thread.number}-${index + 1}`,
    }))
  );
  const gistBefore = new Map(thread.concerns.map(({ gist, id }) => [id, gist]));
  const rewritten = await embedGists(
    changes.filter(({ concernId, gist }) => gistBefore.get(concernId) !== gist)
  );

  const placements = await Promise.all(
    added.map(async ({ vector, ...concern }) => {
      const { accountSpecific, concernId, gist, state, updates } = concern;
      const candidates = accountSpecific
        ? []
        : await findLoops(vector, threadNow);
      const placement = await placeConcern(concern, candidates);
      return {
        ...placement,
        accountSpecific,
        concernId,
        gist,
        state,
        updates,
      };
    })
  );
  return {
    concernChanges: changes,
    placements,
    rejected,
    toIndex: [...added, ...rewritten].map(({ concernId, gist, vector }) => ({
      concernId,
      gist,
      organizationId: thread.organizationId,
      vector,
    })),
  };
};
