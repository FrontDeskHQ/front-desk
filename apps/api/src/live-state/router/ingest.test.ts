import { describe, expect, it, vi } from "vitest";

const queueMocks = vi.hoisted(() => ({
  enqueueThreadRead: vi.fn<(...args: unknown[]) => Promise<void>>(),
  enqueueThreadRun: vi.fn<(...args: unknown[]) => Promise<void>>(),
}));

vi.mock(import("../../lib/queue"), () => ({
  enqueueThreadRead: queueMocks.enqueueThreadRead,
  enqueueThreadRun: queueMocks.enqueueThreadRun,
}));
vi.mock(import("../../lib/external-author"), () => ({
  ensureExternalAuthor: vi
    .fn<(...args: unknown[]) => Promise<string>>()
    .mockResolvedValue("author-1"),
}));
vi.mock(import("../../lib/thread-short-id"), () => ({
  nextThreadShortId: vi
    .fn<(...args: unknown[]) => Promise<number>>()
    .mockResolvedValue(1),
}));

import { ingestRoute } from "./ingest";

const DAY = 24 * 60 * 60 * 1000;

const integration = {
  enabled: true,
  id: "integration-1",
  organizationId: "organization-1",
  type: "slack",
};

/** A db whose organization already imported `importedCount` threads. */
const fakeDb = (importedCount: number) => {
  const threadInsert = vi.fn<(...args: unknown[]) => Promise<void>>();
  const importedThreads = Object.fromEntries(
    Array.from({ length: importedCount }, (_, i) => [`t${i}`, { id: `t${i}` }])
  );
  const base = {
    find: vi
      .fn<(...args: unknown[]) => Promise<Record<string, unknown>>>()
      .mockResolvedValue(importedThreads),
    integration: {
      one: () => ({ get: () => Promise.resolve(integration) }),
    },
  };
  const trx = {
    ...base,
    message: { insert: vi.fn<(...args: unknown[]) => Promise<void>>() },
    thread: {
      first: () => ({ get: () => Promise.resolve() }),
      insert: threadInsert,
    },
  };
  const db = {
    ...base,
    transaction: vi.fn<
      (handler: (input: { trx: typeof trx }) => Promise<unknown>) => unknown
    >((handler) => handler({ trx })),
  };
  return { db, threadInsert };
};

const importThread = (
  db: ReturnType<typeof fakeDb>["db"],
  rootCreatedAt: Date
) =>
  ingestRoute.customMutations.importThread.handler({
    db: db as never,
    req: {
      context: { internalApiKey: true },
      input: {
        externalThreadId: "ext-1",
        integrationId: integration.id,
        messages: [
          {
            author: { externalId: "u1", name: "User" },
            body: "hello",
            createdAt: rootCreatedAt,
            externalMessageId: "m1",
          },
        ],
        provider: "slack",
        thread: { title: "Hello" },
      },
    },
  } as never) as Promise<{ outcome: string }>;

describe("thread import limit", () => {
  it("gives every workspace 1,000 threads, minus what it imported", async () => {
    const { db } = fakeDb(40);
    await expect(
      ingestRoute.customMutations.threadImportAllowance.handler({
        db: db as never,
        req: {
          context: { internalApiKey: true },
          input: { integrationId: integration.id },
        },
      } as never)
    ).resolves.toStrictEqual({ remaining: 960 });
  });

  it("imports a recent thread while under the limit", async () => {
    const { db, threadInsert } = fakeDb(999);
    await expect(
      importThread(db, new Date(Date.now() - 30 * DAY))
    ).resolves.toStrictEqual({ outcome: "imported" });
    expect(threadInsert).toHaveBeenCalledOnce();
  });

  it("refuses a thread once 1,000 have been imported", async () => {
    const { db, threadInsert } = fakeDb(1000);
    await expect(
      importThread(db, new Date(Date.now() - 30 * DAY))
    ).resolves.toStrictEqual({ outcome: "exhausted" });
    expect(threadInsert).not.toHaveBeenCalled();
  });

  it("refuses a thread that started more than 6 months ago", async () => {
    const { db, threadInsert } = fakeDb(0);
    await expect(
      importThread(db, new Date(Date.now() - 200 * DAY))
    ).resolves.toStrictEqual({ outcome: "too-old" });
    expect(db.transaction).not.toHaveBeenCalled();
    expect(threadInsert).not.toHaveBeenCalled();
  });
});
