import { threadImportCutoff } from "@workspace/schemas/integration/shared";
import type { ThreadImportStatus } from "@workspace/schemas/integration/shared";
import { describe, expect, it } from "vitest";

import type { LiveStateFetchClient } from "./live-state";
import { runThreadImport } from "./thread-import";
import type { ThreadImportCandidate } from "./thread-import";

const DAY = 24 * 60 * 60 * 1000;

type Outcome = "imported" | "exists" | "exhausted" | "too-old";

/** A fetch client whose core knows no threads and answers `importThread`. */
const fakeCore = (options: {
  remaining: number;
  outcome?: (externalThreadId: string) => Outcome;
}) => {
  const loaded: string[] = [];
  const reports: ThreadImportStatus[] = [];
  const fetchClient = {
    mutate: {
      ingest: {
        importThread: ({ externalThreadId }: { externalThreadId: string }) => {
          loaded.push(externalThreadId);
          return Promise.resolve({
            outcome: options.outcome?.(externalThreadId) ?? "imported",
          });
        },
        reportThreadImport: ({ status }: { status: ThreadImportStatus }) => {
          reports.push(status);
          return Promise.resolve({ ok: true });
        },
        threadImportAllowance: () =>
          Promise.resolve({ remaining: options.remaining }),
        unknownExternalThreads: ({
          externalThreadIds,
        }: {
          externalThreadIds: string[];
        }) => Promise.resolve({ externalThreadIds }),
      },
    },
  } as unknown as LiveStateFetchClient;
  return { fetchClient, loaded, reports };
};

/** One channel listing `pages` in the given order. */
const source = (pages: ThreadImportCandidate[][]) => ({
  channels: [
    (async function* listPages() {
      yield* pages;
    })(),
  ],
  load: (candidate: ThreadImportCandidate) =>
    Promise.resolve({
      externalThreadId: candidate.externalThreadId,
      messages: [
        {
          author: { externalId: "u1", name: "User" },
          body: "hi",
          createdAt: new Date(candidate.startedAt),
          externalMessageId: `${candidate.externalThreadId}-m1`,
        },
      ],
      thread: { title: candidate.externalThreadId },
    }),
});

const run = (
  core: ReturnType<typeof fakeCore>,
  pages: ThreadImportCandidate[][]
) =>
  runThreadImport(
    {
      fetchClient: core.fetchClient,
      integrationId: "int_1",
      provider: "slack",
      runId: "run_1",
    },
    () => Promise.resolve(source(pages) as never)
  );

describe(runThreadImport, () => {
  it("skips threads older than the import window, even out of order", async () => {
    const now = Date.now();
    const cutoff = threadImportCutoff(new Date(now)).getTime();
    const core = fakeCore({ remaining: 1000 });

    // Like Discord: an old but still-active thread is listed before newer
    // archived ones.
    await run(core, [
      [{ externalThreadId: "old-active", startedAt: cutoff - DAY }],
      [
        { externalThreadId: "new", startedAt: now - DAY },
        { externalThreadId: "edge", startedAt: cutoff + DAY },
        { externalThreadId: "older", startedAt: cutoff - 30 * DAY },
      ],
    ]);

    expect(core.loaded).toStrictEqual(["new", "edge"]);
    expect(core.reports.at(-1)).toMatchObject({
      exhausted: false,
      imported: 2,
      state: "done",
    });
  });

  it("stops at the workspace limit and reports it", async () => {
    const now = Date.now();
    const core = fakeCore({ remaining: 2 });

    await run(core, [
      [
        { externalThreadId: "a", startedAt: now - DAY },
        { externalThreadId: "b", startedAt: now - 2 * DAY },
        { externalThreadId: "c", startedAt: now - 3 * DAY },
      ],
    ]);

    expect(core.loaded).toStrictEqual(["a", "b"]);
    expect(core.reports).toContainEqual(
      expect.objectContaining({ state: "importing", total: 2 })
    );
    expect(core.reports.at(-1)).toMatchObject({
      exhausted: true,
      imported: 2,
      state: "done",
    });
  });

  it("skips a thread the core refuses as too old and keeps going", async () => {
    const now = Date.now();
    const core = fakeCore({
      outcome: (id) => (id === "b" ? "too-old" : "imported"),
      remaining: 1000,
    });

    await run(core, [
      [
        { externalThreadId: "a", startedAt: now - DAY },
        { externalThreadId: "b", startedAt: now - 2 * DAY },
        { externalThreadId: "c", startedAt: now - 3 * DAY },
      ],
    ]);

    expect(core.loaded).toStrictEqual(["a", "b", "c"]);
    expect(core.reports.at(-1)).toMatchObject({
      exhausted: false,
      failed: 0,
      imported: 2,
      state: "done",
    });
  });
});
