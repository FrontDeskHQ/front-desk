import { describe, expect, it } from "vitest";

import {
  buildRepositoryBackfillPayload,
  toggleRepositorySelection,
} from "./github-selection";

describe("developer GitHub selection", () => {
  it("toggles repository selection without allowing duplicate entries", () => {
    expect(
      toggleRepositorySelection(["owner/alpha"], "owner/beta")
    ).toStrictEqual(["owner/alpha", "owner/beta"]);
    expect(
      toggleRepositorySelection(["owner/alpha", "owner/beta"], "owner/alpha")
    ).toStrictEqual(["owner/beta"]);
    expect(
      toggleRepositorySelection(["owner/alpha"], "owner/alpha")
    ).toStrictEqual([]);
  });

  it("keeps selected backfills explicit and represents all as a separate choice", () => {
    expect(
      buildRepositoryBackfillPayload({
        allRepositories: false,
        selectedRepositories: ["owner/beta", "owner/alpha", "owner/beta"],
      })
    ).toStrictEqual({
      allRepositories: false,
      repositories: ["owner/alpha", "owner/beta"],
    });
    expect(
      buildRepositoryBackfillPayload({
        allRepositories: true,
        selectedRepositories: ["owner/alpha"],
      })
    ).toStrictEqual({ allRepositories: true });
  });
});
