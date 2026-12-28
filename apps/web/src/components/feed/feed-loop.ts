import type { InferLiveObject } from "@live-state/sync";
import { withoutDeletedThreads } from "@workspace/schemas/loops";
import { isFrontDeskOriginated } from "@workspace/schemas/message-roles";
import type { schema } from "api/schema";
import { createContext, useContext } from "react";

/** What a loop query has to include for the feed. */
export const includeFeed = {
  actions: true,
  concerns: {
    include: {
      thread: {
        include: { author: true, messages: { include: { author: true } } },
      },
    },
  },
  history: true,
} as const;

export type FeedLoop = InferLiveObject<typeof schema.loop, typeof includeFeed>;
export type FeedAction = FeedLoop["actions"][number];
export type FeedThread = FeedLoop["concerns"][number]["thread"];
export type FeedAuthor = FeedThread["author"];
export type ExternalEntity = InferLiveObject<typeof schema.externalEntity>;

export interface Member {
  image: string | null;
  /** False once they left. Their name still shows in the history. */
  isActive: boolean;
  name: string;
}

/** What every card looks up: who is reading, their team, issues and PRs. */
export interface FeedData {
  /** By external key. */
  entities: ReadonlyMap<string, ExternalEntity>;
  /** By user id. */
  members: ReadonlyMap<string, Member>;
  userId: string;
}

export const FeedDataContext = createContext<FeedData | null>(null);

export const useFeedData = (): FeedData => {
  const data = useContext(FeedDataContext);
  if (!data) {
    throw new Error("Feed cards need a FeedDataContext");
  }
  return data;
};

export const firstName = (name: string): string => name.split(/\s+/)[0] ?? name;

/** "Lena, Sam and Ivy" */
export const nameList = (names: readonly string[]): string =>
  new Intl.ListFormat("en").format(names).replace(/, and /, " and ");

export const messagesOf = (thread: FeedThread): FeedThread["messages"] =>
  thread.messages.toSorted(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)
  );

/** Whoever the thread is with. A teammate can have opened it for them. */
export const customerOf = (thread: FeedThread): FeedAuthor =>
  messagesOf(thread).find(({ author }) => !author.userId)?.author ??
  thread.author;

/** The loop's threads, each once. */
export const threadsOf = (loop: FeedLoop): FeedThread[] => [
  ...new Map(
    withoutDeletedThreads(loop.concerns).map(({ thread }) => [
      thread.id,
      thread,
    ])
  ).values(),
];

/** The loop's customers, each once. */
export const customersOf = (loop: FeedLoop): FeedAuthor[] => [
  ...new Map(
    threadsOf(loop).map((thread) => {
      const customer = customerOf(thread);
      return [customer.id, customer];
    })
  ).values(),
];

export const customerOfConcern = (
  loop: FeedLoop,
  concernId: string
): FeedAuthor | undefined => {
  const thread = loop.concerns.find(({ id }) => id === concernId)?.thread;
  return thread && customerOf(thread);
};

/**
 * Whether the thread has a message the Agent hasn't read, so that a reply could
 * miss it. What went out from this loop is no news. The API checks it again.
 */
export const isUnread = (loop: FeedLoop, thread: FeedThread): boolean => {
  const messages = messagesOf(thread);
  const lastRead = messages.findIndex(
    ({ id }) => id === thread.agentReadMessageId
  );
  const sent = new Set(loop.actions.map(({ messageId }) => messageId));
  return messages
    .slice(lastRead + 1)
    .some(({ id, origin }) => !sent.has(id) && !isFrontDeskOriginated(origin));
};
