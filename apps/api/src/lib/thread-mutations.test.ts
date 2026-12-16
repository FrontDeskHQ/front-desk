import { invokeCapability } from "@connectors/framework";
import { STATUS_DONE } from "@workspace/schemas/signals";
import { describe, expect, it, vi } from "vitest";

import { runMarkDuplicate, runSetThreadStatus } from "./thread-mutations";

vi.mock(import("@connectors/framework"), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, invokeCapability: vi.fn<typeof invokeCapability>() };
});

const organizationId = "org-a";

describe(runMarkDuplicate, () => {
  it("rejects a deleted target thread", async () => {
    const source = {
      deletedAt: null,
      id: "source-thread",
      organizationId,
      status: 0,
    };
    const deletedTarget = {
      deletedAt: new Date("2026-08-11T12:00:00.000Z"),
      id: "deleted-target",
      name: "Deleted target",
      organizationId,
    };
    const first = vi.fn((where: { deletedAt?: Date | null; id: string }) => ({
      get: async () =>
        where.id === source.id
          ? source
          : where.deletedAt === null
            ? null
            : deletedTarget,
    }));
    const update = vi.fn();
    const db = {
      insert: vi.fn(),
      thread: { first, update },
    } as unknown as Parameters<typeof runMarkDuplicate>[0];

    await expect(
      runMarkDuplicate(
        db,
        {
          duplicateOfThreadId: deletedTarget.id,
          organizationId,
          threadId: source.id,
        },
        { userId: null, userName: null }
      )
    ).rejects.toThrow(
      expect.objectContaining({ reason: "TARGET_THREAD_NOT_FOUND" })
    );

    expect(update).not.toHaveBeenCalled();
  });
});

describe(runSetThreadStatus, () => {
  it.each([3, 7])(
    "rejects unknown status %i without writing",
    async (status) => {
      const thread = { id: "thread-a", organizationId, status: 0 };
      const update = vi.fn<() => Promise<void>>();
      const db = {
        thread: { one: () => ({ get: async () => thread }), update },
      } as unknown as Parameters<typeof runSetThreadStatus>[0];

      await expect(
        runSetThreadStatus(
          db,
          { organizationId, status, threadId: thread.id },
          { userId: null, userName: null }
        )
      ).rejects.toThrow(expect.objectContaining({ reason: "INVALID_STATUS" }));

      expect(update).not.toHaveBeenCalled();
    }
  );

  it("marks a thread done without touching its linked GitHub issue", async () => {
    const thread = {
      externalIssueId: "github:123:acme:api",
      id: "thread-1",
      organizationId,
      status: 0,
    };
    const update = vi.fn<(...args: unknown[]) => Promise<void>>();
    const find = vi.fn<(...args: unknown[]) => Promise<unknown>>();
    const db = {
      find,
      thread: { one: () => ({ get: async () => thread }), update },
    } as unknown as Parameters<typeof runSetThreadStatus>[0];

    await runSetThreadStatus(
      db,
      { organizationId, status: STATUS_DONE, threadId: thread.id },
      { userId: null, userName: null }
    );

    expect(update).toHaveBeenCalledWith(thread.id, { status: STATUS_DONE });
    expect(find).not.toHaveBeenCalled();
    expect(invokeCapability).not.toHaveBeenCalled();
  });
});
