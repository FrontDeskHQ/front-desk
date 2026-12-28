import type { ReplyAction } from "@workspace/schemas/signals";

import { sendReply } from "../../send-reply";
import type { ActionHandler } from "../types";

export const replyHandler: ActionHandler<ReplyAction> = {
  async apply(action, ctx) {
    await sendReply(ctx.db, {
      acceptedByUserId: ctx.actorUserId,
      draft: action.draftMarkdown,
      organizationId: ctx.organizationId,
      ownerUserId: null,
      threadId: ctx.threadId,
    });
  },
};
