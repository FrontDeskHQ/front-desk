import { api } from "../lib/api";
import { findSimilarConcerns } from "../lib/concern-index";
import type { LoopCandidate } from "./place-concern";
import type { ThreadSnapshot } from "./read-concerns";

/** Several concerns can be in one loop, so look at more of them than loops. */
const SIMILAR_CONCERNS = 40;
export const MAX_CANDIDATES = 8;
const GISTS_PER_LOOP = 4;

interface FoundLoop {
  concerns: { gist: string; id: string }[];
  id: string;
  isOpen: boolean;
  title: string;
}

/**
 * The closest loops this thread is not already in, best match first. A loop the
 * customer withdrew from counts: they may have come back to it.
 */
export const rankLoops = (
  loops: FoundLoop[],
  concernIds: string[],
  thread: ThreadSnapshot
): LoopCandidate[] => {
  const rank = new Map(concernIds.map((id, index) => [id, index]));
  const position = (id: string) => rank.get(id) ?? Number.POSITIVE_INFINITY;
  const alreadyIn = new Set(
    thread.concerns
      .filter((concern) => concern.state !== "withdrawn")
      .map((concern) => concern.loopId)
  );

  return loops
    .filter((loop) => !alreadyIn.has(loop.id))
    .map((loop) => ({
      ...loop,
      concerns: loop.concerns.toSorted(
        (a, b) => position(a.id) - position(b.id)
      ),
    }))
    .toSorted(
      (a, b) =>
        position(a.concerns[0]?.id ?? "") - position(b.concerns[0]?.id ?? "")
    )
    .slice(0, MAX_CANDIDATES)
    .map(({ concerns, id, isOpen, title }) => ({
      gists: concerns.slice(0, GISTS_PER_LOOP).map((concern) => concern.gist),
      id,
      isOpen,
      title,
    }));
};

export const findLoops = async (
  vector: number[],
  thread: ThreadSnapshot
): Promise<LoopCandidate[]> => {
  const { organizationId } = thread;
  const concernIds = await findSimilarConcerns(vector, {
    limit: SIMILAR_CONCERNS,
    organizationId,
  });
  const loops = await api.query.loop.ofConcerns({ concernIds, organizationId });
  return rankLoops(loops, concernIds, thread);
};
