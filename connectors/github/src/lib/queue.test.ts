import { describe, expect, it } from "vitest";

import { buildRepoBackfillJobId } from "./queue";

describe("GitHub developer-action queue keys", () => {
  it("uses one stable backfill key per organization and repository", () => {
    const first = buildRepoBackfillJobId("org-a", "owner/repo");
    const repeated = buildRepoBackfillJobId("org-a", "owner/repo");
    const otherRepository = buildRepoBackfillJobId("org-a", "owner/other");

    expect(repeated).toBe(first);
    expect(otherRepository).not.toBe(first);
  });
});
