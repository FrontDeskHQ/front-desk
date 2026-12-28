import type { ServerDB } from "@live-state/sync/server";
import type { MessageOrigin } from "@workspace/schemas/message-roles";
import { parse } from "@workspace/utils/md-tiptap";
import { ulid } from "ulid";

import type { schema } from "../live-state/schema";
import { errors } from "./errors";

type Db = Pick<
  ServerDB<typeof schema>,
  "author" | "message" | "thread" | "user"
>;

const replyRequiresSender = (message: string) =>
  errors.preconditionFailed("REPLY_REQUIRES_SENDER", message);

/**
 * Who a reply goes out as. The Agent has no identity of its own and never
 * authors a message (ADR 0017): an accepted reply is sent by whoever accepted
 * it, an autonomous one by the loop's owner.
 */
const resolveSender = async (
  db: Db,
  {
    acceptedByUserId,
    ownerUserId,
  }: { acceptedByUserId: string | null; ownerUserId: string | null }
): Promise<{ id: string; name: string }> => {
  const userId = acceptedByUserId ?? ownerUserId;
  if (!userId) {
    throw replyRequiresSender(
      "Assign this to a teammate so the Agent can reply on their behalf"
    );
  }
  const user = await db.user.one(userId).get();
  // Falling back on somebody else would send one person's reply as another.
  if (!user?.name) {
    throw replyRequiresSender("Add a name to your profile before replying");
  }
  return { id: userId, name: user.name };
};

/** Sends a reply, in Markdown. Returns the message's id. */
export const sendReply = async (
  db: Db,
  {
    acceptedByUserId,
    draft,
    isAgentWritten = true,
    organizationId,
    ownerUserId,
    threadId,
  }: {
    /** Null when the Agent sends it by itself. */
    acceptedByUserId: string | null;
    draft: string;
    /** Not when the person who sends it wrote it themselves. */
    isAgentWritten?: boolean;
    organizationId: string;
    /** Whose name it goes out under when the Agent sends it. */
    ownerUserId: string | null;
    threadId: string;
  }
): Promise<string> => {
  const thread = await db.thread.one(threadId).get();
  if (!thread || thread.organizationId !== organizationId) {
    throw errors.notFound("thread");
  }
  const text = draft.trim();
  if (text.length === 0) {
    throw errors.badRequest("REPLY_DRAFT_EMPTY", "The reply can't be empty");
  }
  const sender = await resolveSender(db, {
    acceptedByUserId,
    ownerUserId,
  });

  const author = await db.author
    .first({ organizationId, userId: sender.id })
    .get();
  const authorId = author?.id ?? ulid().toLowerCase();
  if (!author) {
    await db.author.insert({
      id: authorId,
      metaId: null,
      name: sender.name,
      organizationId,
      userId: sender.id,
    });
  }

  const id = ulid().toLowerCase();
  const agentOrigin: MessageOrigin = acceptedByUserId
    ? "agent_read"
    : "agent_auto";
  await db.message.insert({
    authorId,
    content: JSON.stringify(parse(text)),
    createdAt: new Date(),
    externalMessageId: null,
    id,
    origin: isAgentWritten ? agentOrigin : null,
    threadId,
  });
  return id;
};
