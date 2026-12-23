import type { ConcernChange, ConcernPlacement } from "@workspace/schemas/loops";

import type { IndexedConcern } from "../lib/concern-index";
import { embedTexts } from "../lib/embedding";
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

  // Derived from the run, so doing a run again overwrites its own vectors.
  const added = newConcerns.map((concern, index) => ({
    ...concern,
    concernId: `${thread.threadId}:${thread.number}-${index + 1}`,
  }));
  const gistBefore = new Map(thread.concerns.map(({ gist, id }) => [id, gist]));
  const rewritten = changes.filter(
    ({ concernId, gist }) => gistBefore.get(concernId) !== gist
  );
  const embedded = [...added, ...rewritten];
  const vectors = await embedTexts(embedded.map(({ gist }) => gist));
  const toIndex = embedded.flatMap(({ concernId }, index) => {
    const vector = vectors[index];
    return vector
      ? [
          {
            concernId,
            organizationId: thread.organizationId,
            threadId: thread.threadId,
            vector,
          },
        ]
      : [];
  });

  const placements = await Promise.all(
    added.map(async (concern, index) => {
      const vector = vectors[index];
      const candidates =
        concern.accountSpecific || !vector
          ? []
          : await findLoops(vector, thread);
      return {
        ...(await placeConcern(concern, candidates)),
        concernId: concern.concernId,
        gist: concern.gist,
        state: concern.state,
      };
    })
  );
  return { concernChanges: changes, placements, rejected, toIndex };
};
