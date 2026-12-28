import type { ServerDB } from "@live-state/sync/server";
import { z } from "zod";

import { withLockedLoop } from "../live-state/locked-transaction";
import type { schema } from "../live-state/schema";
import { errors } from "./errors";

export const assignLoopInputSchema = z.object({
  loopId: z.string(),
  ownerUserId: z.string(),
});

type Db = ServerDB<typeof schema>;

export const requireLoop = async (db: Db, loopId: string) => {
  const loop = await db.loop.one(loopId).get();
  if (!loop) {
    throw errors.notFound("loop", { id: loopId });
  }
  return loop;
};

export const runAssignLoop = async (
  db: Db,
  { loopId, ownerUserId }: z.infer<typeof assignLoopInputSchema>
): Promise<void> => {
  const { organizationId } = await requireLoop(db, loopId);
  const member = await db.organizationUser
    .first({ enabled: true, organizationId, userId: ownerUserId })
    .get();
  if (!member) {
    throw errors.badRequest(
      "OWNER_NOT_IN_ORGANIZATION",
      "This person isn't a member of this workspace"
    );
  }
  await withLockedLoop(loopId, async (trx) => {
    await trx.loop.update(loopId, { ownerUserId, updatedAt: new Date() });
  });
};
