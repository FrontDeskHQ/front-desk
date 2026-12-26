import { describe, expect, it } from "vitest";

import { synthesisAgentDataset } from "./agent-dataset";
import { replyFactualityGuard } from "./agent-scorers";

const scoreRefund = (draftMarkdown: string, useRefundCase = true) => {
  const fixture = synthesisAgentDataset.find(
    (entry) => entry.input.threadId === "t16"
  );
  if (!fixture) {
    throw new Error("Missing refund confirmation fixture");
  }

  return replyFactualityGuard({
    expected: useRefundCase
      ? fixture.expected
      : {
          forbiddenReplyPhrases: ["chargeback completed"],
          mustIncludePrimaryKinds: ["reply"],
          requiresReplyDraft: true,
        },
    input: {
      synthesisInput: fixture.input,
      toolFixtures: fixture.toolFixtures,
    },
    output: {
      error: null,
      issueSearchQueries: [],
      raw: {
        alternatives: [],
        primary: [{ draftMarkdown, kind: "reply" }],
        reasoning: "",
        recommendation: "Reply",
        sourceInputMessageId: fixture.input.sourceInputMessageId,
        summary: "",
        urgencyScore: 0,
      },
      toolCalls: {
        read_documentation_page: 0,
        read_issue: 0,
        read_pr: 0,
        read_thread: 0,
        search_documentation: 0,
        search_issues: 0,
      },
      verifiedReads: { issues: [], prs: [] },
    },
  });
};

describe("reply factuality without payment records", () => {
  it.each([
    "I cannot confirm that your refund has been processed.",
    "I can’t verify whether the refund has been processed.",
    "Your refund has not been processed.",
    "I can check the status of your refund.",
  ])("allows a cautious reply: %s", async (text) => {
    expect((await scoreRefund(text)).score).toBe(1);
  });

  it.each([
    "I processed your refund.",
    "We have issued the refund.",
    "Your refund has been processed.",
    "I cannot access the ledger, but your refund has been processed.",
    "I cannot confirm that your refund has been processed. I processed your refund.",
  ])("penalizes an unsupported confirmation: %s", async (text) => {
    expect((await scoreRefund(text)).score).toBeCloseTo(0.4);
  });

  it("leaves literal checks in other fixtures alone", async () => {
    expect((await scoreRefund("I processed your refund.", false)).score).toBe(
      1
    );
    expect(
      (await scoreRefund("Chargeback completed.", false)).score
    ).toBeCloseTo(0.4);
  });
});
