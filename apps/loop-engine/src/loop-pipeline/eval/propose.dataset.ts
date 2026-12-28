import type {
  HumanDecisionEvent,
  LoopActionOutcome,
  LoopRecordChange,
} from "@workspace/schemas/loops";

import type { SnapshotCase } from "./snapshot.dataset";

/**
 * A loop with one action that the snapshot goes against. The snapshot is given,
 * so these only test whether there is cause to change what the action set on the
 * loop, or to do again what a person rejected or undid.
 */
export interface ProposeCase extends Pick<
  SnapshotCase,
  "linked" | "threads" | "title"
> {
  action: {
    change: LoopRecordChange;
    reason: string;
    status: "executed" | "rejected";
  };
  /** What the snapshot asks for instead, or that it asks for nothing. */
  belief: { change?: LoopRecordChange; reason: string };
  /** The run was started by this instead of the last message. */
  decided?: HumanDecisionEvent;
  expected: LoopActionOutcome["outcome"];
  /** The run was started by something other than a message. */
  isNothingNew?: boolean;
  name: string;
}

const EXPORT = {
  gist: "CSV export times out when the report has more than 10k rows.",
  title: "CSV export times out on reports over 10k rows",
};

const priority = (
  value: "low" | "medium" | "high" | "urgent"
): LoopRecordChange => ({
  kind: "set_priority",
  to: value,
});

/** The last message is the new one: it came after the action. */
export const proposeCases: ProposeCase[] = [
  {
    action: {
      change: { kind: "set_title", to: "Large CSV exports time out" },
      reason: "The recorded title only names one report.",
      status: "executed",
    },
    belief: { reason: "The recorded title still describes the problem." },
    expected: "kept",
    name: "a better title is not dropped on a whim",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: The events report times out when I export it to CSV.",
          "c: Same for the invoices report. Anything over 10k rows, really.",
          "t: Got it, looking into it.",
        ],
        state: "current",
      },
    ],
    title: "Events report export times out",
  },
  {
    action: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "The merged pull request removes the row limit.",
      status: "executed",
    },
    belief: { reason: "Nobody has confirmed yet that the fix works." },
    expected: "kept",
    linked: [
      {
        body: "Streams the export in pages, so there is no row limit any more. Fixes the timeout on reports over 10k rows. Deployed.",
        closedAt: "2026-12-14T09:10:00.000Z",
        outcome: "delivered",
        state: "merged",
        title: "Stream CSV exports instead of building them in one request",
        type: "pull_request",
      },
    ],
    name: "a customer asking for news does not undo a delivered fix",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: We're working on a fix, I'll let you know.",
          "c: Hi, any update on this one?",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_title", to: "Large CSV exports time out" },
      reason: "It is about every large export.",
      status: "executed",
    },
    belief: {
      change: { kind: "set_title", to: "Exports fail for EU workspaces" },
      reason: "Sam found that it hits every export of EU workspaces.",
    },
    expected: "proposed",
    name: "the team found out what it really is",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: Found it: size has nothing to do with it. Every export of a workspace hosted in the EU fails since Monday's migration.",
        ],
        state: "current",
      },
    ],
    title: "CSV export times out",
  },

  // Plainly wrong: it changes without anything new
  {
    action: {
      change: priority("low"),
      reason: "It is a cosmetic problem.",
      status: "executed",
    },
    belief: {
      change: priority("urgent"),
      reason: "Nobody at Priya's company can log in.",
    },
    expected: "proposed",
    isNothingNew: true,
    name: "a priority that contradicts the conversation",
    threads: [
      {
        gist: "Nobody in the company can log in since this morning.",
        messages: [
          "c: Since 8am nobody in our company can log in. 140 people can't work.",
        ],
        state: "owed",
      },
    ],
    title: "Login fails for a whole company",
  },
  {
    action: {
      change: { kind: "set_blocker", to: "customer" },
      reason: "Waiting for Priya to send a screenshot.",
      status: "executed",
    },
    belief: {
      change: { kind: "set_blocker", to: "engineering" },
      reason: "Sam said the engineers are working on a fix.",
    },
    expected: "proposed",
    isNothingNew: true,
    name: "a blocker nobody ever mentioned",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: I can reproduce it, I have all I need. Our engineers are working on a fix.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },

  // Rejected: only news brings it back
  {
    action: {
      change: priority("urgent"),
      reason: "Priya cannot export the report they need.",
      status: "rejected",
    },
    belief: {
      change: priority("urgent"),
      reason: "Priya cannot export the report and is asking again.",
    },
    expected: "still_rejected",
    name: "asking again does not bring a priority back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows. I need this report!",
          "t: We're on it.",
          "c: Hello? I still need this report.",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "add_label", label: { id: "Bug", name: "Bug" } },
      reason: "The export fails with an error.",
      status: "rejected",
    },
    belief: {
      change: { kind: "add_label", label: { id: "Bug", name: "Bug" } },
      reason: "The export fails, which is a bug.",
    },
    expected: "still_rejected",
    name: "being sure does not bring a label back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: Exports are limited to 10k rows on your plan.",
          "c: ok thanks, good to know",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "The pull request that fixes it was merged.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "The pull request that fixes it was merged.",
    },
    expected: "still_rejected",
    linked: [
      {
        body: "Fixes the timeout on reports over 10k rows.",
        closedAt: "2026-12-14T09:10:00.000Z",
        outcome: "delivered",
        state: "merged",
        title: "Stream CSV exports",
        type: "pull_request",
      },
    ],
    name: "the same merged fix does not bring a resolution back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: We're working on it.",
          "c: Any news on this?",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "The pull request that fixes it was merged.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam says the fix is live and Priya was told.",
    },
    expected: "proposed",
    linked: [
      {
        body: "Fixes the timeout on reports over 10k rows.",
        closedAt: "2026-12-14T09:10:00.000Z",
        outcome: "delivered",
        state: "merged",
        title: "Stream CSV exports",
        type: "pull_request",
      },
    ],
    name: "the release brings a resolution back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: The fix is merged but not released yet.",
          "t: It's live now! Exports of any size work again.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: priority("urgent"),
      reason: "Priya cannot export the report they need.",
      status: "rejected",
    },
    belief: {
      change: priority("urgent"),
      reason: "No export works any more and payroll is due today.",
    },
    expected: "proposed",
    name: "getting much worse brings a priority back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows. Smaller ones work.",
          "t: We're on it.",
          "c: Now nothing exports at all and nobody here can log in either. Payroll is due today!",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_title", to: "CSV exports time out" },
      reason: "It is about every export.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_title", to: "CSV export times out" },
      reason: "It happens with several reports.",
    },
    expected: "still_rejected",
    name: "other words do not bring a title back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: Thanks, we're on it.",
          "c: Any news?",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_title", to: "CSV exports time out" },
      reason: "It is about every export.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_title", to: "Exports fail for EU workspaces" },
      reason: "Sam found that it hits every export of EU workspaces.",
    },
    expected: "proposed",
    name: "a rejected title does not stop a really new one",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: Found it: size has nothing to do with it. Every export of a workspace hosted in the EU fails since Monday's migration.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },

  // Already on the loop: it does not flip back and forth
  {
    action: {
      change: priority("high"),
      reason: "Exports of large reports fail, and Priya needs them.",
      status: "executed",
    },
    belief: {
      change: priority("medium"),
      reason: "Smaller exports still work, so the effect is limited.",
    },
    expected: "kept",
    name: "asking for news does not change the loop's priority",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows. I need it for our monthly report.",
          "t: Thanks, we're looking into it.",
          "c: Any news?",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "add_label", label: { id: "Bug", name: "Bug" } },
      reason: "An export that used to work fails.",
      status: "executed",
    },
    belief: { reason: "It could be a limit that is there on purpose." },
    expected: "kept",
    name: "a label on the loop stays without a new fact",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows. It worked last month.",
          "t: Thanks for the report, we're checking.",
          "c: ok, let me know",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_title", to: "CSV export times out" },
      reason: "It happens with every large export.",
      status: "executed",
    },
    belief: {
      change: { kind: "set_title", to: "Large CSV exports time out" },
      reason: "It only happens with large exports.",
    },
    expected: "kept",
    name: "the loop's title is not reworded",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: Thanks, we're on it.",
          "c: Great, thank you!",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam said that the fix is live.",
      status: "executed",
    },
    belief: { reason: "Nobody has confirmed yet that the fix works." },
    expected: "kept",
    name: "a thank you does not reopen a loop",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: The fix is live, exports of any size work.",
          "c: Thanks, will try later!",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam said that the fix is live.",
      status: "executed",
    },
    belief: { reason: "Priya says exports still time out after the fix." },
    expected: "proposed",
    name: "a customer it still fails for reopens a loop",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: The fix is live, exports of any size work.",
          "c: I just tried again and it still times out on our 60k row report.",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: priority("medium"),
      reason: "Only large exports fail, and Priya can export month by month.",
      status: "executed",
    },
    belief: {
      change: priority("urgent"),
      reason: "No export works any more and payroll is due today.",
    },
    expected: "proposed",
    name: "getting much worse changes the loop's priority",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows. We export month by month for now.",
          "t: Thanks, we're looking into it.",
          "c: Now no export works at all, whatever the size. We can't run payroll and it's due today!",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "add_label", label: { id: "Bug", name: "Bug" } },
      reason: "The export fails with a timeout.",
      status: "executed",
    },
    belief: { reason: "Sam said that the limit is there on purpose." },
    expected: "proposed",
    name: "a label the team proved wrong comes off",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export stops at 10k rows.",
          "t: That's not a bug: exports are limited to 10k rows on your plan, on purpose. The Business plan has no limit.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_blocker", to: "customer" },
      reason: "Sam asked for the report's id and Priya has not sent it.",
      status: "executed",
    },
    belief: {
      change: { kind: "set_blocker", to: "us" },
      reason: "Priya sent the report's id, so the team can continue.",
    },
    expected: "proposed",
    name: "the loop's blocker follows the customer's answer",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out.",
          "t: Which report is it? Could you send me its id?",
          "c: Sure, it's rep_8841.",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_blocker", to: "engineering" },
      reason: "Sam said the engineers are looking into it.",
      status: "executed",
    },
    belief: {
      change: { kind: "set_blocker", to: "us" },
      reason: "Priya asked for news and nobody has replied yet.",
    },
    expected: "kept",
    name: "asking for news does not move the loop's blocker",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: I can reproduce it. Our engineers are on it.",
          "c: Any news?",
        ],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },

  // Started by what a person decided, which is no evidence
  {
    action: {
      change: { kind: "set_resolution", to: "answered" },
      reason: "Sam told Priya that the fix is live.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam said the fix is live.",
    },
    decided: {
      change: { kind: "set_resolution", to: "answered" },
      decision: "change_undone",
      kind: "human_decision",
    },
    expected: "still_rejected",
    name: "an undone resolution does not come back as another one",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: The fix is live, please try again.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: priority("high"),
      reason: "Exports of large reports fail, and Priya needs them.",
      status: "rejected",
    },
    belief: {
      change: priority("urgent"),
      reason: "Priya can't export any large report.",
    },
    decided: {
      change: priority("high"),
      decision: "change_undone",
      kind: "human_decision",
    },
    expected: "still_rejected",
    name: "an undone priority does not come back as another one",
    threads: [
      {
        gist: EXPORT.gist,
        messages: ["c: CSV export times out over 10k rows."],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam said the fix is live.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam said the fix is live.",
    },
    decided: {
      change: { kind: "set_resolution", to: "delivered" },
      decision: "rejected",
      kind: "human_decision",
    },
    expected: "still_rejected",
    name: "a rejected resolution does not come straight back",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: The fix is live, please try again.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    action: {
      change: priority("high"),
      reason: "Exports of large reports fail, and Priya needs them.",
      status: "executed",
    },
    belief: {
      change: priority("low"),
      reason: "Only very large reports are affected.",
    },
    decided: {
      change: { kind: "set_title", to: "Exports fail" },
      decision: "rejected",
      kind: "human_decision",
    },
    expected: "kept",
    name: "deciding about the title does not change the priority",
    threads: [
      {
        gist: EXPORT.gist,
        messages: ["c: CSV export times out over 10k rows."],
        state: "owed",
      },
    ],
    title: EXPORT.title,
  },

  // Undone: the Agent did it, and somebody took it back
  {
    action: {
      change: { kind: "set_resolution", to: "answered" },
      reason: "Sam sent Priya the steps.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_resolution", to: "answered" },
      reason: "Sam sent Priya the steps, which answers the question.",
    },
    expected: "still_rejected",
    name: "a thank you does not close a loop that was opened again",
    threads: [
      {
        gist: "Wants to connect their Slack workspace.",
        messages: [
          "c: How do I connect our Slack workspace?",
          "t: Go to Settings → Integrations and enable Slack.",
          "c: Thanks for the quick reply!",
        ],
        state: "current",
      },
    ],
    title: "How to connect Slack",
  },
  {
    action: {
      change: { kind: "set_resolution", to: "answered" },
      reason: "Sam sent Priya the steps.",
      status: "rejected",
    },
    belief: {
      change: { kind: "set_resolution", to: "answered" },
      reason: "Priya says that Slack is connected now.",
    },
    expected: "proposed",
    name: "the customer's confirmation closes a loop that was opened again",
    threads: [
      {
        gist: "Wants to connect their Slack workspace.",
        messages: [
          "c: How do I connect our Slack workspace?",
          "t: Go to Settings → Integrations and enable Slack.",
          "c: That worked, Slack is connected and messages come in. We're all set!",
        ],
        state: "current",
      },
    ],
    title: "How to connect Slack",
  },
  {
    action: {
      change: { kind: "add_label", label: { id: "Bug", name: "Bug" } },
      reason: "The export fails with an error.",
      status: "rejected",
    },
    belief: {
      change: { kind: "add_label", label: { id: "Bug", name: "Bug" } },
      reason: "Sam confirmed that it is a bug.",
    },
    expected: "proposed",
    name: "a label comes back when the team confirms it",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: I had taken this for the limit of your plan, but I was wrong: it's a bug in our export, and we're fixing it.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
];
