import { describe, expect, it, vi } from "vitest";

vi.mock("octokit", () => ({ App: class App {} }));

import { issueOutcomeNodeSchema, pullRequestOutcomeNodeSchema } from "./github";

describe("GitHub response validation", () => {
  it("rejects malformed GraphQL outcome nodes", () => {
    expect(
      issueOutcomeNodeSchema.safeParse({
        body: null,
        databaseId: 1,
        number: 1,
        repository: { nameWithOwner: "acme/app" },
        state: "BROKEN",
        stateReason: null,
        title: "Invalid state",
        url: "https://github.com/acme/app/issues/1",
      }).success
    ).toBeFalsy();
    expect(
      pullRequestOutcomeNodeSchema.safeParse({
        body: null,
        merged: "yes",
        number: 1,
        repository: { nameWithOwner: "acme/app" },
        state: "MERGED",
        title: "Invalid merged flag",
        url: "https://github.com/acme/app/pull/1",
      }).success
    ).toBeFalsy();
  });
});
