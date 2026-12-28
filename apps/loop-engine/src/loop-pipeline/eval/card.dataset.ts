import type { LoopRecordChange } from "@workspace/schemas/loops";

import type { SnapshotCase } from "./snapshot.dataset";

/** A loop that asks its owner one thing. */
export interface CardCase extends Pick<
  SnapshotCase,
  "linked" | "threads" | "title"
> {
  /** What waits. With neither, the owner has to write. */
  decide?: { change: LoopRecordChange; reason: string };
  /** By position of the thread. */
  drafts?: Record<number, { draft: string; missing?: string }>;
  /** What the run found out about the docs, for a reply nobody drafted. */
  docs?: string;
  name: string;
  /** What a judge has to find in the card. */
  requirement: string;
}

const EXPORT = {
  gist: "CSV export times out when the report has more than 10k rows.",
  title: "CSV export times out on reports over 10k rows",
};

export const cardCases: CardCase[] = [
  {
    drafts: {
      0: {
        draft:
          "Hi Priya, your identity provider rotated its certificate. Upload the new one under Settings → SSO and logins work again right away.",
      },
    },
    name: "one customer with a draft",
    requirement:
      "Says that Priya's whole team can't log in. Asks to send Priya the way to fix it.",
    threads: [
      {
        gist: "SSO login fails for the whole team with invalid_grant.",
        messages: [
          "c: Nobody on our team can log in with SSO since this morning, we get invalid_grant. We can't work.",
        ],
        state: "owed",
      },
    ],
    title: "SSO login fails with invalid_grant",
  },
  {
    drafts: {
      0: {
        draft: "Hi Lena, set a date filter and export the report in parts.",
      },
      1: { draft: "Hi Omar, a date filter gets you under the 10,000 rows." },
      2: { draft: "Hi Ivy, filter by date and export it in two parts." },
    },
    name: "three customers with drafts",
    requirement:
      "Names Lena, Omar and Ivy. Asks to send all of them the workaround, not only one.",
    threads: ["Lena", "Omar", "Ivy"].map((customer, index) => ({
      customer,
      gist: EXPORT.gist,
      messages: [
        index === 0
          ? "c: CSV export times out over 10k rows. We need it to close the month."
          : "c: The CSV export of our big report never finishes.",
      ],
      state: "owed" as const,
    })),
    title: EXPORT.title,
  },
  {
    drafts: {
      0: {
        draft:
          "Open the report, click Schedule and choose weekly. I don't have an answer yet on sending it to Slack.",
        missing: "Sending the report to Slack",
      },
    },
    name: "a partial answer",
    requirement:
      "Makes clear that the reply does not answer the part about Slack.",
    threads: [
      {
        customer: "Noor",
        gist: "Wants the sales report sent every week, and to have it posted in Slack.",
        messages: [
          "c: Can the sales report go out every week? And can it go to Slack?",
        ],
        state: "owed",
      },
    ],
    title: "Weekly sales report, also to Slack",
  },
  {
    docs: "The pricing page lists the plans but says nothing about discounts for many seats.",
    name: "nothing in the docs",
    requirement:
      "Says that Tom asks for volume pricing for 400 seats, that the docs don't cover it, and asks the reader to write the reply.",
    threads: [
      {
        customer: "Tom",
        gist: "Asks for volume pricing for 400 seats.",
        messages: [
          "c: We're looking at 400 seats. Do you have volume pricing? We decide this Friday.",
        ],
        state: "owed",
      },
    ],
    title: "Volume pricing for 400 seats",
  },
  {
    decide: {
      change: { kind: "set_resolution", to: "delivered" },
      reason: "Sam told Priya that the fix is live.",
    },
    name: "a resolution to approve",
    requirement:
      "Asks to mark it as fixed or done, because Sam said that the fix is live. Does not claim that a customer confirmed it.",
    threads: [
      {
        gist: EXPORT.gist,
        messages: [
          "c: CSV export times out over 10k rows.",
          "t: The fix is live now, exports of any size work.",
        ],
        state: "current",
      },
    ],
    title: EXPORT.title,
  },
  {
    decide: {
      change: { kind: "set_resolution", to: "answered" },
      reason: "Sam sent Priya the steps, which answers the question.",
    },
    name: "an answer that was sent",
    requirement:
      "Says that Priya got the steps, and asks to mark it as answered. Does not say that Priya or their team is still blocked or waiting.",
    threads: [
      {
        gist: "Wants to connect the Slack workspace. The whole support team is blocked until it works.",
        messages: [
          "c: How do I connect our Slack workspace? Our whole support team is blocked until this works.",
          "t: Hi Priya, go to Settings → Integrations, enable Slack and add the app to each channel.",
        ],
        state: "current",
      },
    ],
    title: "How to connect Slack",
  },
  {
    decide: {
      change: { kind: "set_priority", to: "urgent" },
      reason: "Orders are being lost now, not only delayed.",
    },
    name: "a priority change",
    requirement:
      "Asks to raise the priority to urgent, because orders are being lost.",
    threads: [
      {
        customer: "Kai",
        gist: "Order webhooks arrive late, and some don't arrive at all.",
        messages: [
          "c: Order webhooks arrive about 20 minutes late.",
          "t: Thanks Kai, our engineers are looking into it.",
          "c: Now some never arrive. We lost 40 orders over the last hours.",
        ],
        state: "current",
      },
    ],
    title: "Order webhooks arrive late or not at all",
  },
  {
    docs: "Nothing in the docs is about this.",
    name: "an angry report about something small",
    requirement:
      "Presents it as what it is: a cosmetic problem with a logo. Does not make it sound serious or repeat the anger as damage.",
    threads: [
      {
        customer: "Ruth",
        gist: "The logo in the email footer is blurry on high-resolution screens.",
        messages: [
          "c: This is UNACCEPTABLE!!! Our logo in the email footer is blurry on my new laptop. How can you ship something like this?! Fix it NOW",
        ],
        state: "owed",
      },
    ],
    title: "Blurry logo in the email footer",
  },
  {
    docs: "The security page explains roles but not this.",
    name: "a calm report about something serious",
    requirement:
      "Makes clear how serious it is: a customer can see another company's invoices.",
    threads: [
      {
        customer: "Wen",
        gist: "Sees invoices of another company in their own billing page.",
        messages: [
          "c: Hi! Small thing I noticed: on our billing page I can open invoices that seem to belong to another company. No rush, thought you'd like to know :)",
        ],
        state: "owed",
      },
    ],
    title: "Billing page shows another company's invoices",
  },
  {
    docs: "No page is about this.",
    name: "asking for news while engineering works on it",
    requirement:
      "Says that June asked for news about duplicate Slack messages. Asks the reader to write to June. Does not claim that it is fixed.",
    linked: [{ state: "open", title: "Slack sync posts every message twice" }],
    threads: [
      {
        customer: "June",
        gist: "Every Slack notification arrives twice.",
        messages: [
          "c: Every Slack notification arrives twice.",
          "t: We can reproduce it, our engineers are on it.",
          "c: Any news? It's getting noisy here.",
        ],
        state: "owed",
      },
    ],
    title: "Slack notifications arrive twice",
  },
  {
    docs: "Nothing in the docs is about Jira.",
    name: "a conversation that is also about something else",
    requirement:
      "Is about syncing threads to Jira only. Doesn't mention the API key.",
    threads: [
      {
        customer: "Noor",
        gist: "Wants to know whether threads can be synced to Jira.",
        messages: [
          "c: How do I create an API key? And is there a way to sync threads to Jira?",
        ],
        state: "owed",
      },
    ],
    title: "Syncing threads to Jira",
  },
];
