/**
 * Mocked loops for the feed prototype. Nothing here comes from the API.
 *
 * A `FeedLoop` is the loop's *content* (who, what, copy). Its *behavior* lives
 * in machine.ts as a `CardState`. Each loop declares the state it starts in;
 * from there only the machine moves it.
 *
 * Copy rule from the spec: each item is one sentence covering what happened,
 * who's waiting, and what's ready. "Loop" never appears in user-facing copy.
 */

import type { CardState } from "./machine";

/** The three loop kinds the feed covers (spec: product/agent/feed.md). */
export type LoopKind = "customer_waiting" | "escalation" | "fix_shipped";

export type Priority = "urgent" | "high" | "medium" | "low";

export interface Person {
  name: string;
  company?: string;
}

export interface ThreadRef {
  id: string;
  /** The `#1842` number threads show everywhere in the app. */
  shortId: number;
  title: string;
  customer: Person;
}

/** The engineering issue a loop waits on or that shipped, if any. */
export interface IssueRef {
  key: string;
  title: string;
}

/** What the Agent has prepared for the user, if anything. */
export type Ready =
  | { kind: "draft"; to: string; preview: string; count?: number }
  | { kind: "nothing"; reason: string };

export interface FeedLoop {
  id: string;
  kind: LoopKind;
  priority: Priority;
  /** Who is owed something. For escalations that's still the customer. */
  waitingOn: Person;
  /** When the person started waiting (ms epoch). Drives sort + wait time. */
  waitingSince: number;
  /** Only the current user's threads (spec: multi-thread loops are per-assignee). */
  threads: ThreadRef[];
  ready: Ready;
  issue?: IssueRef;
  /** The primary action's label while the loop needs you. */
  primaryLabel: string;
  /** One sentence per status the copy differs in. */
  copy: {
    needsYou: string;
    agentWorking: string;
    handled: string;
  };
  initialState: CardState;
}

const NOW = Date.now();
const min = (n: number) => NOW - n * 60_000;
const hrs = (n: number) => NOW - n * 3_600_000;

export const CURRENT_USER = "Alex";

export const MOCK_LOOPS: FeedLoop[] = [
  {
    copy: {
      agentWorking:
        "The CSV export fix shipped. The Agent is drafting updates for the 3 customers who reported it.",
      handled:
        "Told Acme, Northwind and Globex that the CSV export fix shipped.",
      needsYou:
        "The CSV export fix shipped 2h ago and 3 customers haven't been told. Updates are drafted.",
    },
    id: "loop-csv-fix",
    issue: { key: "ENG-412", title: "CSV export timeout on >10k rows" },
    initialState: { status: "needs_you", view: "collapsed" },
    kind: "fix_shipped",
    primaryLabel: "Send all 3",
    priority: "high",
    ready: {
      count: 3,
      kind: "draft",
      preview:
        "Good news: the CSV export bug you reported is fixed and live. Exports over 10k rows now finish…",
      to: "Acme, Northwind, Globex",
    },
    threads: [
      {
        customer: { company: "Acme", name: "Lena Ortiz" },
        id: "t-101",
        shortId: 1832,
        title: "CSV export times out on large workspaces",
      },
      {
        customer: { company: "Northwind", name: "Sam Patel" },
        id: "t-102",
        shortId: 1838,
        title: "Export to CSV never finishes",
      },
      {
        customer: { company: "Globex", name: "Ivy Chen" },
        id: "t-103",
        shortId: 1841,
        title: "Report download stuck at 99%",
      },
    ],
    waitingOn: { company: "Acme +2", name: "Lena Ortiz" },
    waitingSince: hrs(26),
  },
  {
    copy: {
      agentWorking:
        "Priya at Lumen Health can't log in with SSO. The Agent is checking the SSO setup docs.",
      handled: "Replied to Priya at Lumen Health with the SSO certificate fix.",
      needsYou:
        "Priya at Lumen Health can't log in with SSO since this morning. A reply is drafted from the SSO docs.",
    },
    id: "loop-sso",
    initialState: { status: "needs_you", view: "collapsed" },
    kind: "customer_waiting",
    primaryLabel: "Send",
    priority: "urgent",
    ready: {
      kind: "draft",
      preview:
        "Hi Priya, this looks like the IdP certificate rotated overnight. Could you re-upload the new…",
      to: "Priya",
    },
    threads: [
      {
        customer: { company: "Lumen Health", name: "Priya Nair" },
        id: "t-201",
        shortId: 1851,
        title: "SSO login fails since this morning",
      },
    ],
    waitingOn: { company: "Lumen Health", name: "Priya Nair" },
    waitingSince: min(47),
  },
  {
    copy: {
      agentWorking:
        "Halcyon's webhook timeouts are escalated to Maya. The Agent asked her for an update.",
      handled:
        "Maya answered on ENG-377 and the Agent passed it on to Halcyon.",
      needsYou:
        "Maya hasn't answered on the webhook timeouts in 2 days and Halcyon has waited since Tuesday. A nudge is drafted.",
    },
    id: "loop-webhook-escalation",
    issue: { key: "ENG-377", title: "Webhook delivery timeouts" },
    initialState: { status: "needs_you", view: "collapsed" },
    kind: "escalation",
    primaryLabel: "Nudge Maya",
    priority: "high",
    ready: {
      kind: "draft",
      preview:
        "Hey Maya, Halcyon is still seeing webhook timeouts on ENG-377. Any update I can pass on?",
      to: "Maya (engineer)",
    },
    threads: [
      {
        customer: { company: "Halcyon", name: "Noor Haddad" },
        id: "t-301",
        shortId: 1790,
        title: "Webhooks timing out on order events",
      },
    ],
    waitingOn: { company: "Halcyon", name: "Noor Haddad" },
    waitingSince: hrs(52),
  },
  {
    copy: {
      agentWorking:
        "Tom at Brightline asked about volume pricing for 40 seats. The Agent is looking for an answer.",
      handled: "Replied to Tom at Brightline with the volume pricing page.",
      needsYou:
        "Tom at Brightline asked about volume pricing for 40 seats. The Agent found nothing in your docs.",
    },
    id: "loop-pricing",
    initialState: { status: "needs_you", view: "collapsed" },
    kind: "customer_waiting",
    primaryLabel: "Write reply",
    priority: "medium",
    ready: { kind: "nothing", reason: "No pricing info in your docs" },
    threads: [
      {
        customer: { company: "Brightline", name: "Tom Becker" },
        id: "t-401",
        shortId: 1849,
        title: "Volume pricing for 40 seats",
      },
    ],
    waitingOn: { company: "Brightline", name: "Tom Becker" },
    waitingSince: hrs(3),
  },
  {
    copy: {
      agentWorking:
        "The Agent asked Jordan about the rate-limit bug on ENG-398 and checks back at 3pm.",
      handled:
        "Jordan confirmed a fix for ENG-398 and the Agent told Pinecrest.",
      needsYou:
        "Jordan hasn't answered on the rate-limit bug (ENG-398) and Pinecrest is waiting. A nudge is drafted.",
    },
    id: "loop-rate-limit",
    issue: { key: "ENG-398", title: "Rate limiter counts retries twice" },
    initialState: { status: "agent_working", view: "collapsed" },
    kind: "escalation",
    primaryLabel: "Nudge Jordan",
    priority: "medium",
    ready: {
      kind: "draft",
      preview: "Hey Jordan, any ETA on ENG-398? Pinecrest is asking.",
      to: "Jordan (engineer)",
    },
    threads: [
      {
        customer: { company: "Pinecrest", name: "Ola Brandt" },
        id: "t-501",
        shortId: 1812,
        title: "Hitting rate limits on bulk import",
      },
    ],
    waitingOn: { company: "Pinecrest", name: "Ola Brandt" },
    waitingSince: hrs(5),
  },
  {
    copy: {
      agentWorking:
        "Wen at Kitebase asked how to rotate API keys. The Agent is drafting a reply.",
      handled: "Replied to Wen at Kitebase with the API key rotation steps.",
      needsYou:
        "Wen at Kitebase asked how to rotate API keys. A reply is drafted from the API docs.",
    },
    id: "loop-api-keys",
    initialState: { status: "handled", view: "collapsed" },
    kind: "customer_waiting",
    primaryLabel: "Send",
    priority: "low",
    ready: {
      kind: "draft",
      preview:
        "Hi Wen, you can rotate keys from Settings → API. The old key keeps working for 24h…",
      to: "Wen",
    },
    threads: [
      {
        customer: { company: "Kitebase", name: "Wen Zhao" },
        id: "t-601",
        shortId: 1853,
        title: "How do I rotate API keys?",
      },
    ],
    waitingOn: { company: "Kitebase", name: "Wen Zhao" },
    waitingSince: min(25),
  },
  {
    copy: {
      agentWorking:
        "The date-picker fix shipped. The Agent is drafting an update for Orbital.",
      handled: "Told Orbital that the date-picker fix shipped.",
      needsYou:
        "The date-picker fix shipped and Orbital hasn't been told. An update is drafted.",
    },
    id: "loop-datepicker",
    issue: { key: "ENG-355", title: "Date picker ignores workspace timezone" },
    initialState: { status: "handled", view: "collapsed" },
    kind: "fix_shipped",
    primaryLabel: "Send",
    priority: "low",
    ready: {
      kind: "draft",
      preview:
        "Hi Rafa, the date-picker timezone bug is fixed and live as of this morning.",
      to: "Rafa",
    },
    threads: [
      {
        customer: { company: "Orbital", name: "Rafa Lima" },
        id: "t-701",
        shortId: 1760,
        title: "Date picker shows the wrong timezone",
      },
    ],
    waitingOn: { company: "Orbital", name: "Rafa Lima" },
    waitingSince: hrs(30),
  },
  {
    copy: {
      agentWorking:
        "Dana at Fieldnote wants dark mode in the embed widget. The Agent is watching PR #881.",
      handled:
        "PR #881 merged and the Agent told Dana at Fieldnote that dark mode is live.",
      needsYou:
        "Dana at Fieldnote wants dark mode in the embed widget. PR #881 is still open.",
    },
    id: "loop-dark-mode",
    issue: { key: "PR #881", title: "Embed widget dark mode" },
    initialState: {
      status: "snoozed",
      until: { kind: "event", label: "PR #881 merges" },
      view: "collapsed",
    },
    kind: "customer_waiting",
    primaryLabel: "Reply",
    priority: "low",
    ready: { kind: "nothing", reason: "Waiting on PR #881" },
    threads: [
      {
        customer: { company: "Fieldnote", name: "Dana Kim" },
        id: "t-801",
        shortId: 1701,
        title: "Dark mode for the embed widget",
      },
    ],
    waitingOn: { company: "Fieldnote", name: "Dana Kim" },
    waitingSince: hrs(72),
  },
];
