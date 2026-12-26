import type { LoopEvent } from "@workspace/schemas/loops";
import { jsonContentToPlainText, safeParseJSON } from "@workspace/utils/tiptap";

import type { api } from "../lib/api";
import type { LinkedWork } from "./linked-work";

/** The loop as it stands when a run starts. */
export type Loop = Awaited<ReturnType<typeof api.query.loop.read>>;

const MAX_BODY_CHARS = 4000;
/** Connectors keep only the text, so a screenshot arrives as an empty message. */
const NO_TEXT = "[no text, probably an attachment you can't see]";

export const clip = (text: string, maxChars: number): string =>
  text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;

/** One JSON object a line, or "None". */
export const lines = (items: object[]): string =>
  items.map((item) => JSON.stringify(item)).join("\n") || "None";

/** Short ids for the prompt, which a model repeats without mistakes. */
export const labeled = <T>(items: T[], prefix: string) =>
  items.map((item, index) => ({ item, label: `${prefix}${index + 1}` }));

/** The loop, its conversations and its linked work, as every prompt shows them. */
export const describeLoop = ({
  events,
  linkedWork,
  loop,
}: {
  events: LoopEvent[];
  linkedWork: LinkedWork[];
  loop: Loop;
}) => {
  const newIds = new Set(events.flatMap((event) => event.messageIds));
  const concerns = labeled(loop.concerns, "c");
  const threadLabels = new Map(
    labeled(loop.threads, "t").map(({ item, label }) => [item.id, label])
  );
  const concernLabels = new Map(
    concerns.map(({ item, label }) => [item.id, label])
  );
  const description = `# The loop as recorded
${JSON.stringify({
  mayBeRegressionOf: loop.regressionOf?.title,
  resolution: loop.resolution,
  title: loop.title,
})}

# What just happened
${lines(
  events.flatMap(({ concernId, kind }) => {
    const concern = concernLabels.get(concernId);
    // Its thread was deleted.
    return concern ? [{ concern, event: kind }] : [];
  })
)}

# Concerns
${lines(
  concerns.map(({ item, label }) => ({
    id: label,
    conversation: threadLabels.get(item.threadId),
    state: item.state,
    gist: item.gist,
  }))
)}

# Conversations, oldest message first
A conversation can also touch on things that belong to other loops. Ignore those.
${loop.threads
  .map(
    (
      thread
    ) => `## ${threadLabels.get(thread.id)}: ${JSON.stringify(thread.title)}
${lines(
  thread.messages.map((message) => ({
    from: message.from,
    author: message.authorName,
    sentAt: message.sentAt,
    ...(newIds.has(message.id) && { new: true }),
    text:
      jsonContentToPlainText(safeParseJSON(message.content)).trim() || NO_TEXT,
  }))
)}`
  )
  .join("\n\n")}

# Issues and pull requests linked to these conversations
${lines(
  linkedWork.map((work) => ({
    type: work.type,
    conversations: work.threadIds.map((id) => threadLabels.get(id)),
    title: work.title,
    state: work.isDraft ? "draft" : work.state,
    outcome: work.outcome,
    ...(work.replacedBy && { replacedBy: work.replacedBy }),
    closedAt: work.closedAt,
    assignees: work.assignees,
    body: clip(work.body ?? "", MAX_BODY_CHARS),
  }))
)}`;
  return { concerns, description };
};
