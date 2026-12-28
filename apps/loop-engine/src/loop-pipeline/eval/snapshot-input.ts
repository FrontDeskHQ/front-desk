import type { ConcernEvent } from "@workspace/schemas/loops";
import { getDefaultActionAutonomy } from "@workspace/schemas/signals";

import { toMessages } from "../../thread-pipeline/eval/conversation";
import type { SnapshotInput } from "../build-snapshot";
import type { SnapshotCase } from "./snapshot.dataset";

const LABELS = ["Bug", "Feature request", "Question", "Billing"];
const IDS_APART = 100;

/** What the last message of a conversation did to its concern. */
const triggerOf = (messages: string[]): ConcernEvent["kind"] => {
  if (messages.at(-1)?.startsWith("t:")) {
    return "concern_current";
  }
  return messages.length > 1 ? "follow_up" : "concern_attached";
};

/** A case written out as what a run would gather. */
export const toSnapshotInput = ({
  linked = [],
  relatedIssues = [],
  threads,
  title,
}: SnapshotCase): SnapshotInput => {
  const conversations = threads.map(
    ({ customer, messages, startsAfter }, index) =>
      toMessages(messages, {
        customer,
        firstNumber: index * IDS_APART + 1,
        startsAfter,
      })
  );
  return {
    events: threads.slice(-1).map(({ messages }) => ({
      concernId: `concern-${threads.length - 1}`,
      kind: triggerOf(messages),
      messageIds: (conversations.at(-1) ?? []).slice(-1).map(({ id }) => id),
    })),
    linkedWork: linked.map((work, index) => ({
      assignees: [],
      body: work.body ?? null,
      closedAt:
        work.closedAt ??
        (work.state === "open" ? null : "2026-12-17T10:00:00.000Z"),
      externalKey: `github:acme/app#${index + 1}`,
      isDraft: false,
      outcome: work.outcome ?? null,
      replacedBy: work.replacedBy ?? null,
      state: work.state,
      threadIds: ["thread-0"],
      title: work.title,
      type: work.type ?? "issue",
      url: `https://github.com/acme/app/${work.type === "pull_request" ? "pull" : "issues"}/${index + 1}`,
    })),
    loop: {
      actions: [],
      autonomy: getDefaultActionAutonomy(),
      blocker: null,
      card: null,
      concerns: threads.map(({ gist, state }, index) => ({
        accountSpecific: false,
        gist,
        id: `concern-${index}`,
        state,
        threadId: `thread-${index}`,
      })),
      id: "loop",
      labels: [],
      linkedWork: [],
      isNotNeeded: false,
      organizationId: "eval",
      pendingSince: null,
      priority: null,
      regressionOf: null,
      resolution: "unresolved",
      threads: conversations.map((messages, index) => ({
        id: `thread-${index}`,
        messages,
        title: "",
      })),
      title,
      workspaceLabels: LABELS.map((name) => ({ id: name, name })),
    },
    now: new Date("2026-12-18T09:00:00.000Z"),
    related: {
      docs: [],
      issues: relatedIssues.map((issue, index) => ({
        ...issue,
        externalKey: `github:acme/app#${index + 100}`,
        url: `https://github.com/acme/app/issues/${index + 100}`,
      })),
      pullRequests: [],
    },
  };
};
