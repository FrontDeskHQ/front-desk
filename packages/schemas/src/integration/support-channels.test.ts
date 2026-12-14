import { describe, expect, it } from "vitest";

import type { ThreadImportStatus } from "./shared";
import { channelsAwaitingImport } from "./support-channels";

const general = { id: "C1", name: "general" };
const help = { id: "C2", name: "help" };
const at = "2026-12-14T00:00:00.000Z";

const done = (failed: number): ThreadImportStatus => ({
  exhausted: false,
  failed,
  finishedAt: at,
  imported: 3,
  startedAt: at,
  state: "done",
});

describe(channelsAwaitingImport, () => {
  it("offers every selected channel before any import", () => {
    expect(channelsAwaitingImport([general, help], [])).toStrictEqual([
      general,
      help,
    ]);
  });

  it("treats channels of a clean or running run as covered", () => {
    expect(
      channelsAwaitingImport(
        [general, help],
        [
          { channels: [general], status: done(0) },
          { channels: [help], status: { startedAt: at, state: "finding" } },
        ]
      )
    ).toStrictEqual([]);
  });

  it("offers a channel again after a run that failed", () => {
    expect(
      channelsAwaitingImport(
        [general, help],
        [{ channels: [general, help], status: done(1) }]
      )
    ).toStrictEqual([general, help]);
  });

  it("offers a channel whose run never reported a status", () => {
    expect(
      channelsAwaitingImport([general], [{ channels: [general], status: null }])
    ).toStrictEqual([general]);
  });

  it("offers only channels added since the last import", () => {
    expect(
      channelsAwaitingImport(
        [general, help],
        [{ channels: [general], status: done(0) }]
      )
    ).toStrictEqual([help]);
  });
});
