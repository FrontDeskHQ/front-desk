import type { ServerDB } from "@live-state/sync/server";
import { isLoopOpen, isLoopShareable } from "@workspace/schemas/loops";
import { z } from "zod";

import type { schema } from "../live-state/schema";

export const loopsOfConcernsInputSchema = z.object({
  concernIds: z.array(z.string()).max(200),
  organizationId: z.string(),
});

type Db = ServerDB<typeof schema>;

/**
 * The loops these concerns are in that a new concern could join, with the given concerns' current gists.
 * Unknown ids are left out: the vector index can name a concern whose run was
 * never saved.
 */
export const runLoopsOfConcerns = async (
  db: Db,
  { concernIds, organizationId }: z.infer<typeof loopsOfConcernsInputSchema>
) => {
  if (concernIds.length === 0) {
    return [];
  }
  const matched = await db.concern
    .where({ id: { $in: concernIds }, organizationId })
    .get();
  const loopIds = [...new Set(matched.map((concern) => concern.loopId))];
  if (loopIds.length === 0) {
    return [];
  }
  const loops = await db.loop
    .where({ id: { $in: loopIds }, organizationId })
    .include({ concerns: true })
    .get();

  return loops
    .filter((loop) => isLoopShareable(loop.concerns))
    .map((loop) => ({
      concerns: matched
        .filter((concern) => concern.loopId === loop.id)
        .map(({ gist, id }) => ({ gist, id })),
      id: loop.id,
      isOpen: isLoopOpen(
        loop.resolution,
        loop.concerns.map((concern) => concern.state)
      ),
      title: loop.title,
    }));
};
