/**
 * Mocked loops for the feed prototype. Nothing here comes from the API.
 *
 * A `FeedLoop` is the loop's *content*. Its *behavior* lives in machine.ts as
 * a `CardState`. Each loop declares the state it starts in; from there only
 * the machine moves it. What a card shows of this content, per state, is
 * decided in card-content.ts (`DISCLOSURE`).
 *
 * Every loop carries the same parts:
 *   subject   What we're talking about: one thread, a group of threads, a PR.
 *   context   What happened so far, in one sentence. No ask in it.
 *   now       What matters now, per status: the ask, what the Agent is doing,
 *             or how it ended.
 *   history   The loop's timeline. Spans threads, issues and PRs.
 *   ready     What the Agent prepared (a draft, or nothing and why).
 *   agentLine What the Agent writes on the needs-you row (lead + ask).
 *
 * Copy rule from the spec: users see sentences; "loop" never appears.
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

/**
 * What the loop is about. Decides the card's "face":
 * - thread: one customer, so their avatar and name are the face.
 * - group:  several threads on one problem. The problem is the face; people
 *           collapse to a count. Never one person standing in for a group.
 * - pr:     a pull request is the face; threads hang off it.
 */
export type Subject =
  | { kind: "thread" }
  | { kind: "group"; title: string }
  | {
      kind: "pr";
      number: number;
      title: string;
      author: string;
      openedAt: number;
    };

export interface HistoryEntry {
  /** When it happened; for a merged entry, the latest time. */
  at: number;
  /**
   * A merged entry's earliest time: the same thing done by several people
   * is one entry ("Lena, Sam and Ivy reported…"), shown as "26h–9h ago".
   */
  since?: number;
  /**
   * Who did it: a person's name, "The Agent", or a system ("GitHub").
   * A merged entry names them all, by first name.
   */
  actor: string;
  /**
   * What happened, in substance, after the actor's name: "reported that SSO
   * stopped working for their whole team this morning", not "opened the
   * thread". One line at card width.
   */
  text: string;
  /**
   * The Agent prepared what `ready` holds. The expanded needs-you card hides
   * this entry: the draft under the timeline is that step.
   */
  drafted?: true;
  /**
   * Doesn't move the story: follow-ups, the Agent's bookkeeping. Folded
   * where it happened, so it never hides what does matter. The Agent sets
   * this when it writes the entry.
   */
  minor?: true;
}

/** What the Agent has prepared for the user, if anything. */
export type Ready =
  | {
      kind: "draft";
      /**
       * Contact ids (contacts.ts), one per person. Several means one draft
       * per person, each opening with their name.
       */
      to: string[];
      /** The first line or so, for the collapsed card. */
      preview: string;
      /** The whole draft, for the expanded card. */
      body: string;
    }
  | { kind: "nothing"; reason: string };

/** The needs-you row: `lead` (primary) then `ask` (muted). */
export interface AgentLine {
  /** Opens with the person; says the stakes in words. */
  lead: string;
  /** Ends on a question the main button answers. */
  ask: string;
  /**
   * The same move as an instruction, for the expanded card's "now" step,
   * where the draft that does it sits right below ("Send Priya the fix.").
   */
  move: string;
}

export interface FeedLoop {
  id: string;
  kind: LoopKind;
  priority: Priority;
  subject: Subject;
  /** When the owed person started waiting (ms epoch). Drives sort + wait. */
  waitingSince: number;
  /** Only the current user's threads (spec: multi-thread loops are per-assignee). */
  threads: ThreadRef[];
  issue?: IssueRef;
  /**
   * What the Agent writes on the needs-you row, as rich text with mentions
   * (`@{kind:key|label}`, see rich-text.tsx). Writing rules in
   * product/agent/feed.md, "How the agent writes a card".
   */
  agentLine?: AgentLine;
  context: string;
  now: {
    /**
     * Where the loop stands while it needs you. On a loop with an Agent line,
     * this is the expanded card's "now" step, before the move: only what's
     * true now and isn't in the history (no times, no causes, no "drafted").
     * Mentions allowed. Empty when the move says it all.
     */
    needsYou: string;
    agentWorking: string;
    handled: string;
  };
  history: HistoryEntry[];
  ready: Ready;
  /** The primary action's label while the loop needs you. */
  primaryLabel: string;
  initialState: CardState;
}

const NOW = Date.now();
const min = (n: number) => NOW - n * 60_000;
const hrs = (n: number) => NOW - n * 3_600_000;

export const CURRENT_USER = "Alex";

/** Teammates the Agent's lines mention. Real ones come from members. */
export const MOCK_TEAMMATES: Record<string, { name: string; role: string }> = {
  Ana: { name: "Ana Ruiz", role: "Engineer" },
  Jordan: { name: "Jordan Lee", role: "Engineer" },
  Maya: { name: "Maya Okafor", role: "Engineer" },
};

export const MOCK_LOOPS: FeedLoop[] = [
  {
    agentLine: {
      ask: "Send each of them the update?",
      move: "Send each of them the update.",
      lead: "@{person:Lena Ortiz|Lena}, @{person:Sam Patel|Sam} and @{person:Ivy Chen|Ivy} are still waiting on the CSV export timeouts, but the fix shipped 2h ago in @{issue:ENG-412}.",
    },
    context:
      "Acme, Northwind and Globex reported CSV exports timing out. The fix for ENG-412 shipped 2h ago.",
    history: [
      {
        actor: "Lena, Sam and Ivy",
        at: hrs(9),
        since: hrs(26),
        text: "reported CSV exports timing out",
      },
      {
        actor: "The Agent",
        at: hrs(9),
        minor: true,
        text: "matched all 3 to the export timeout in ENG-412",
      },
      { actor: "GitHub", at: hrs(2), text: "merged PR #866; the ENG-412 fix is live" },
      { actor: "The Agent", at: hrs(1), text: "drafted an update for each of them", drafted: true },
    ],
    id: "loop-csv-fix",
    initialState: { status: "needs_you", view: "collapsed" },
    issue: { key: "ENG-412", title: "CSV export timeout on >10k rows" },
    kind: "fix_shipped",
    now: {
      agentWorking: "The Agent is drafting updates for the 3 customers.",
      handled: "Told Acme, Northwind and Globex that the fix shipped.",
      needsYou: "None of them know it's fixed.",
    },
    primaryLabel: "Send all 3",
    priority: "high",
    ready: {
      kind: "draft",
      preview:
        "Good news: the CSV export bug you reported is fixed and live. Exports over 10k rows now finish…",
      body:
        "Good news: the CSV export bug you reported is fixed and live. Exports over 10k rows now finish in under a minute, and large downloads no longer stall at 99%.\n\nYou don't need to change anything on your side. If an export still times out, reply here and I'll look at it right away.",
      to: ["Lena Ortiz:#1832", "Sam Patel:#1838", "Ivy Chen:#1841"],
    },
    subject: { kind: "group", title: "CSV export timeout on >10k rows" },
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
    waitingSince: hrs(26),
  },
  {
    agentLine: {
      ask: "Send @{person:Priya Nair|Priya} the fix?",
      move: "Send @{person:Priya Nair|Priya} the fix.",
      lead: "@{person:Priya Nair|Priya}'s whole team at @{company:Lumen Health} has been locked out since this morning, likely a rotated SSO certificate.",
    },
    context: "Priya at Lumen Health can't log in with SSO since this morning.",
    history: [
      { actor: "Priya Nair", at: min(47), text: "reported that SSO stopped working for their whole team this morning" },
      {
        actor: "The Agent",
        at: min(40),
        text: "traced it to a rotated IdP certificate, using your SSO docs",
      },
      { actor: "The Agent", at: min(38), text: "drafted the fix: re-upload the new certificate", drafted: true },
    ],
    id: "loop-sso",
    initialState: { status: "needs_you", view: "collapsed" },
    kind: "customer_waiting",
    now: {
      agentWorking: "The Agent is checking the SSO setup docs.",
      handled: "Replied to Priya with the SSO certificate fix.",
      needsYou: "Their team is still locked out.",
    },
    primaryLabel: "Send",
    priority: "urgent",
    ready: {
      kind: "draft",
      preview:
        "Hi Priya, this looks like the IdP certificate rotated overnight. Could you re-upload the new…",
      body:
        "Hi Priya, this looks like the IdP certificate rotated overnight. Could you re-upload the new certificate under Settings → Security → SSO? Your IdP admin can export it as a .pem file.\n\nOnce it's uploaded, sign-in should work right away for everyone on your team.",
      to: ["Priya Nair:#1851"],
    },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Lumen Health", name: "Priya Nair" },
        id: "t-201",
        shortId: 1851,
        title: "SSO login fails since this morning",
      },
    ],
    waitingSince: min(47),
  },
  {
    agentLine: {
      ask: "Nudge @{teammate:Ana} to review it?",
      move: "Nudge @{teammate:Ana} to review it.",
      lead: "@{person:Kai Moreno|Kai} at @{company:Mosaic} and @{person:June Park|June} at @{company:Tandem} both asked for an update today. Their fix, @{pr:874}, has waited 3 days for review.",
    },
    context:
      "PR #874 fixes duplicate Slack messages for Mosaic and Tandem. It has waited 3 days for review.",
    history: [
      {
        actor: "Kai Moreno",
        at: hrs(96),
        text: "reported every Slack message showing up twice in Mosaic",
      },
      { actor: "Ana Ruiz", at: hrs(74), text: "opened PR #874 to dedupe Slack sync" },
      { actor: "June Park", at: hrs(30), text: "reported the same duplicates in Tandem" },
      {
        actor: "Kai and June",
        at: hrs(2),
        since: hrs(4),
        text: "asked for an update",
      },
    ],
    id: "loop-pr-review",
    initialState: { status: "needs_you", view: "collapsed" },
    issue: { key: "ENG-421", title: "Slack sync posts messages twice" },
    kind: "escalation",
    now: {
      agentWorking: "The Agent asked Ana when PR #874 gets reviewed.",
      handled: "PR #874 merged and the Agent told Mosaic and Tandem.",
      needsYou: "Both are waiting on @{teammate:Ana}'s review.",
    },
    primaryLabel: "Nudge Ana",
    priority: "high",
    ready: {
      kind: "draft",
      preview:
        "Hey Ana, Mosaic and Tandem are asking about the Slack duplicates. Can #874 get a review this week?",
      body:
        "Hey Ana, Mosaic and Tandem are asking about the Slack duplicates. Can #874 get a review this week?\n\nBoth asked for an update today, so even a rough date would help.",
      to: ["Ana Ruiz:pr-874"],
    },
    subject: {
      author: "Ana Ruiz",
      kind: "pr",
      number: 874,
      openedAt: hrs(74),
      title: "Dedupe Slack sync messages",
    },
    threads: [
      {
        customer: { company: "Mosaic", name: "Kai Moreno" },
        id: "t-901",
        shortId: 1777,
        title: "Every Slack message shows up twice",
      },
      {
        customer: { company: "Tandem", name: "June Park" },
        id: "t-902",
        shortId: 1821,
        title: "Duplicate messages from Slack",
      },
    ],
    waitingSince: hrs(96),
  },
  {
    agentLine: {
      ask: "Nudge @{teammate:Maya}?",
      move: "Nudge @{teammate:Maya}.",
      lead: "@{person:Noor Haddad|Noor} at @{company:Halcyon} is retrying order webhooks by hand while @{issue:ENG-377} waits on @{teammate:Maya}, who hasn't replied in 2 days.",
    },
    context:
      "Halcyon's webhook timeouts were escalated to Maya on ENG-377 on Tuesday.",
    history: [
      { actor: "Noor Haddad", at: hrs(52), text: "reported order webhooks timing out for Halcyon" },
      { actor: "You", at: hrs(50), text: "escalated it to Maya on ENG-377" },
      {
        actor: "Noor Haddad",
        at: hrs(6),
        text: "said they're retrying order webhooks by hand meanwhile",
      },
      { actor: "The Agent", at: hrs(1), text: "drafted a nudge to Maya", drafted: true },
    ],
    id: "loop-webhook-escalation",
    initialState: { status: "needs_you", view: "collapsed" },
    issue: { key: "ENG-377", title: "Webhook delivery timeouts" },
    kind: "escalation",
    now: {
      agentWorking: "The Agent asked Maya for an update.",
      handled:
        "Maya answered on ENG-377 and the Agent passed it on to Halcyon.",
      needsYou: "@{teammate:Maya} hasn't replied in 2 days.",
    },
    primaryLabel: "Nudge Maya",
    priority: "high",
    ready: {
      kind: "draft",
      preview:
        "Hey Maya, Halcyon is still seeing webhook timeouts on ENG-377. Any update I can pass on?",
      body:
        "Hey Maya, Halcyon is still seeing webhook timeouts on ENG-377. Any update I can pass on?\n\nThey're retrying order events by hand in the meantime.",
      to: ["Maya Okafor:dm"],
    },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Halcyon", name: "Noor Haddad" },
        id: "t-301",
        shortId: 1790,
        title: "Webhooks timing out on order events",
      },
    ],
    waitingSince: hrs(52),
  },
  {
    agentLine: {
      ask: "Your docs don't cover it. Can you write this one?",
      move: "Write @{person:Tom Becker|Tom} the answer.",
      lead: "@{person:Tom Becker|Tom} at @{company:Brightline} is sizing a 40-seat deal and wants volume pricing.",
    },
    context: "Tom at Brightline asked about volume pricing for 40 seats.",
    history: [
      { actor: "Tom Becker", at: hrs(3), text: "asked for volume pricing on a 40-seat deal" },
      { actor: "The Agent", at: hrs(3), text: "checked your docs and pricing page; neither covers volume" },
    ],
    id: "loop-pricing",
    initialState: { status: "needs_you", view: "collapsed" },
    kind: "customer_waiting",
    now: {
      agentWorking: "The Agent is looking for an answer.",
      handled: "Replied to Tom with the volume pricing page.",
      needsYou: "Your docs don't cover it.",
    },
    primaryLabel: "Write reply",
    priority: "medium",
    ready: { kind: "nothing", reason: "No pricing info in your docs" },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Brightline", name: "Tom Becker" },
        id: "t-401",
        shortId: 1849,
        title: "Volume pricing for 40 seats",
      },
    ],
    waitingSince: hrs(3),
  },
  {
    context:
      "Pinecrest hits rate limits on bulk import. It's escalated to Jordan on ENG-398.",
    history: [
      {
        actor: "Ola Brandt",
        at: hrs(5),
        text: "reported bulk imports stopping at the rate limit",
      },
      { actor: "You", at: hrs(4), text: "escalated it to Jordan on ENG-398" },
      { actor: "The Agent", at: hrs(1), text: "asked Jordan for an ETA on ENG-398" },
    ],
    id: "loop-rate-limit",
    initialState: { status: "agent_working", view: "collapsed" },
    issue: { key: "ENG-398", title: "Rate limiter counts retries twice" },
    kind: "escalation",
    now: {
      agentWorking: "The Agent asked Jordan for an ETA and checks back at 3pm.",
      handled: "Jordan confirmed a fix and the Agent told Pinecrest.",
      needsYou: "Jordan hasn't answered. A nudge is drafted.",
    },
    primaryLabel: "Nudge Jordan",
    priority: "medium",
    ready: {
      kind: "draft",
      preview: "Hey Jordan, any ETA on ENG-398? Pinecrest is asking.",
      body:
        "Hey Jordan, any ETA on ENG-398? Pinecrest is asking.\n\nTheir bulk imports keep stopping at the rate limit.",
      to: ["Jordan Lee:eng-398"],
    },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Pinecrest", name: "Ola Brandt" },
        id: "t-501",
        shortId: 1812,
        title: "Hitting rate limits on bulk import",
      },
    ],
    waitingSince: hrs(5),
  },
  {
    context: "Wen at Kitebase asked how to rotate API keys.",
    history: [
      { actor: "Wen Zhao", at: min(25), text: "asked how to rotate API keys" },
      {
        actor: "The Agent",
        at: min(22),
        text: "replied: rotate in Settings → API, the old key works for 24h",
      },
    ],
    id: "loop-api-keys",
    initialState: { status: "handled", view: "collapsed" },
    kind: "customer_waiting",
    now: {
      agentWorking: "The Agent is drafting a reply.",
      handled: "Replied to Wen with the API key rotation steps.",
      needsYou: "A reply is drafted from the API docs.",
    },
    primaryLabel: "Send",
    priority: "low",
    ready: {
      kind: "draft",
      preview:
        "Hi Wen, you can rotate keys from Settings → API. The old key keeps working for 24h…",
      body:
        "Hi Wen, you can rotate keys from Settings → API. The old key keeps working for 24h after you create a new one, so you can swap it in your services without downtime.",
      to: ["Wen Zhao:#1853"],
    },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Kitebase", name: "Wen Zhao" },
        id: "t-601",
        shortId: 1853,
        title: "How do I rotate API keys?",
      },
    ],
    waitingSince: min(25),
  },
  {
    context: "Orbital reported the date picker ignoring their timezone.",
    history: [
      { actor: "Rafa Lima", at: hrs(30), text: "reported the date picker ignoring their workspace timezone" },
      { actor: "GitHub", at: hrs(3), text: "merged the fix; ENG-355 is live" },
      { actor: "The Agent", at: hrs(2), text: "told Rafa the timezone fix is live" },
    ],
    id: "loop-datepicker",
    initialState: { status: "handled", view: "collapsed" },
    issue: { key: "ENG-355", title: "Date picker ignores workspace timezone" },
    kind: "fix_shipped",
    now: {
      agentWorking: "The Agent is drafting an update for Orbital.",
      handled: "Told Orbital that the date-picker fix shipped.",
      needsYou:
        "The fix shipped and Orbital hasn't been told. An update is drafted.",
    },
    primaryLabel: "Send",
    priority: "low",
    ready: {
      kind: "draft",
      preview:
        "Hi Rafa, the date-picker timezone bug is fixed and live as of this morning.",
      body:
        "Hi Rafa, the date-picker timezone bug is fixed and live as of this morning. Dates now follow your workspace timezone everywhere.\n\nThanks for the clear report, it made this one quick to track down.",
      to: ["Rafa Lima:#1760"],
    },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Orbital", name: "Rafa Lima" },
        id: "t-701",
        shortId: 1760,
        title: "Date picker shows the wrong timezone",
      },
    ],
    waitingSince: hrs(30),
  },
  {
    context: "Dana at Fieldnote wants dark mode in the embed widget.",
    history: [
      { actor: "Dana Kim", at: hrs(72), text: "asked for dark mode in the embed widget" },
      { actor: "You", at: hrs(70), text: "linked PR #881, which adds it" },
      { actor: "You", at: hrs(70), text: "snoozed this until PR #881 merges" },
    ],
    id: "loop-dark-mode",
    initialState: {
      status: "snoozed",
      until: { kind: "event", label: "PR #881 merges" },
      view: "collapsed",
    },
    issue: { key: "PR #881", title: "Embed widget dark mode" },
    kind: "customer_waiting",
    now: {
      agentWorking: "The Agent is watching PR #881.",
      handled: "PR #881 merged and the Agent told Dana that dark mode is live.",
      needsYou: "PR #881 is still open.",
    },
    primaryLabel: "Reply",
    priority: "low",
    ready: { kind: "nothing", reason: "Waiting on PR #881" },
    subject: { kind: "thread" },
    threads: [
      {
        customer: { company: "Fieldnote", name: "Dana Kim" },
        id: "t-801",
        shortId: 1701,
        title: "Dark mode for the embed widget",
      },
    ],
    waitingSince: hrs(72),
  },
];
