import type { ConcernState } from "@workspace/schemas/loops";

export interface PipelineCase {
  name: string;
  /** What each loop is about, so a judge can tell a thread's concerns apart. */
  loops: Record<string, string>;
  /**
   * Threads that withdraw a concern and raise it again. One withdrawn concern on
   * each is left out of the scores; any other still counts.
   */
  raisedAgainOn?: string[];
  /** Loops that have to be linked to the closed loop they bring back. */
  regressions?: Record<string, string>;
  /**
   * Each step is one run: a thread and the messages that arrived on it. Or the
   * company delivers every loop that thread is in.
   */
  steps: (
    | { messages: string[]; thread: string }
    | { resolveLoopsOf: string }
  )[];
  /** The loops each thread has to end up in, with its concern's state. */
  threads: Record<string, Record<string, ConcernState>>;
}

const step = (thread: string, ...messages: string[]) => ({ messages, thread });

export const pipelineCases: PipelineCase[] = [
  {
    loops: {
      admin: "How to give a colleague admin rights",
      csvOrder: "CSV export has the columns in the wrong order",
      csvTimeout: "CSV export of large reports times out",
    },
    name: "one bug, five customers",
    steps: [
      step(
        "ana",
        "c: CSV export of our events report times out. It has about 12k rows."
      ),
      step(
        "bo",
        "c: hi",
        "c: the csv download just spins and then says 504. smaller reports work"
      ),
      step("cy", "c: How do I give my colleague admin rights?"),
      step(
        "ana",
        "t: Thanks Ana, we can reproduce it and are working on a fix."
      ),
      step(
        "di",
        "c: Exportar a CSV no funciona con informes grandes, da un error de tiempo de espera."
      ),
      step(
        "cy",
        "t: Under Settings > Members, open the menu next to their name.",
        "c: got it, thank you"
      ),
      step(
        "ed",
        "c: exports to CSV have the columns in a random order, can you keep the order of the table?"
      ),
      step(
        "fi",
        "c: Exports time out for us since we passed 10,000 events. CSV, any browser."
      ),
      step("bo", "c: any news? we need this for the board meeting"),
    ],
    threads: {
      ana: { csvTimeout: "current" },
      bo: { csvTimeout: "owed" },
      cy: { admin: "current" },
      di: { csvTimeout: "owed" },
      ed: { csvOrder: "owed" },
      fi: { csvTimeout: "owed" },
    },
  },
  {
    loops: {
      eventsLimit: "Rate limit on /v1/events, 429 during a backfill",
      outage: "The API answers 503 to every request",
      slow: "API requests are slow but succeed",
    },
    name: "an outage and the noise around it",
    steps: [
      step("a", "c: Is the API down? Every call returns 503 since 9:10."),
      step("b", "c: getting 503 service unavailable on all endpoints"),
      step("c", "c: hello?"),
      step(
        "d",
        "c: Our checkout is down because your API answers 503 to everything we send."
      ),
      step("c", "c: your api is down for us, 503 everywhere"),
      step(
        "e",
        "c: What is the rate limit on /v1/events? We get 429 when we backfill."
      ),
      step(
        "a",
        "t: We're having an incident, status updates are on our status page."
      ),
      step(
        "f",
        "c: API is really slow today, 6 seconds per request, but it works"
      ),
    ],
    threads: {
      a: { outage: "current" },
      b: { outage: "owed" },
      c: { outage: "owed" },
      d: { outage: "owed" },
      e: { eventsLimit: "owed" },
      f: { slow: "owed" },
    },
  },
  {
    loops: {
      audience: "Okta SAML login fails with an audience mismatch",
      azure: "Azure AD login fails with AADSTS50011, reply URL mismatch",
      reset: "Password reset link is expired right away",
      scim: "SCIM provisioning with Okta",
      vague: "Login does not work, no details",
    },
    name: "three SSO threads that only look alike",
    steps: [
      step(
        "okta1",
        "c: SSO via Okta is failing for everyone: 'SAML assertion audience mismatch'."
      ),
      step(
        "azure",
        "c: We can't log in with Azure AD. Error AADSTS50011, the reply URL doesn't match."
      ),
      step(
        "okta2",
        "c: Okta login broken since today. It says the audience in the SAML assertion doesn't match."
      ),
      step("scim", "c: Do you support SCIM provisioning with Okta?"),
      step("vague", "c: login doesn't work"),
      step("vague", "t: Sorry to hear that! What do you see when you try?"),
      step(
        "reset",
        "c: The password reset link says 'expired' the moment I click it."
      ),
    ],
    threads: {
      azure: { azure: "owed" },
      okta1: { audience: "owed" },
      okta2: { audience: "owed" },
      reset: { reset: "owed" },
      scim: { scim: "owed" },
      vague: { vague: "current" },
    },
  },
  {
    loops: {
      dark: "Dark mode",
      schedule: "Scheduled exports",
      slackLate: "Slack messages arrive 10 minutes late",
      slackTwice: "Slack messages or notifications are posted twice",
    },
    name: "threads with two concerns that cross",
    steps: [
      step(
        "a",
        "c: Two things: Slack notifications arrive twice since Monday, and is there a dark mode?"
      ),
      step("b", "c: Would love a dark theme for the dashboard!"),
      step("c", "c: The Slack bot posts every message two times."),
      step("a", "t: The Slack duplicates are fixed now."),
      step("b", "c: Also, our Slack messages come 10 minutes late."),
      step("d", "c: please add dark mode, and scheduled exports too"),
      step("c", "c: never mind, we removed the Slack integration"),
    ],
    threads: {
      a: { dark: "owed", slackTwice: "current" },
      b: { dark: "owed", slackLate: "owed" },
      c: { slackTwice: "withdrawn" },
      d: { dark: "owed", schedule: "owed" },
    },
  },
  {
    loops: {
      deleteA: "Delete the workspace",
      deleteB: "Delete the workspace and its data",
      emailE: "Change the billing email to a given address",
      emailHowTo: "How to change the billing email",
      refundC: "Refund a double charge in November",
      refundD: "Refund a double charge this month",
    },
    name: "account requests never share a loop",
    steps: [
      step("a", "c: Please delete our workspace, we no longer use it."),
      step("b", "c: I'd like to delete my workspace and all its data."),
      step(
        "c",
        "c: We were charged twice in November, please refund one of the payments."
      ),
      step(
        "d",
        "c: Double charge on my card this month. Can I get my money back?"
      ),
      step("e", "c: Can you change the billing email to ap@contoso.example?"),
      step("f", "c: How can I change the billing email myself?"),
      step("a", "t: Done, the workspace is deleted."),
    ],
    threads: {
      a: { deleteA: "current" },
      b: { deleteB: "owed" },
      c: { refundC: "owed" },
      d: { refundD: "owed" },
      e: { emailE: "owed" },
      f: { emailHowTo: "owed" },
    },
  },
  {
    loops: {
      goSdk: "A Go SDK",
      goSignature: "How to verify webhook signatures in Go",
      nodeBatch: "Node SDK uploadBatch times out",
      nodeTypes:
        "metadata is required in the TypeScript types but optional in the docs",
      py313: "Python SDK import fails on Python 3.13",
      pyBatch: "Python SDK upload_batch times out",
    },
    name: "SDK bugs that share words",
    steps: [
      step(
        "py1",
        "c: pip install works but importing your SDK on Python 3.13 raises ImportError: cannot import name 'Mapping' from 'collections'"
      ),
      step(
        "node1",
        "c: Node SDK: client.uploadBatch() times out after 30s with 2,000 records"
      ),
      step(
        "py2",
        "c: Python client: upload_batch times out with 2,000 records"
      ),
      step("py3", "c: Upgraded to python 3.13 and now `import acme` crashes"),
      step(
        "node2",
        "c: The TypeScript types say `metadata` is required in createEvent but the docs say it's optional"
      ),
      step("go", "c: Any plans for a Go SDK?"),
      step("go2", "c: is there an official golang client?"),
      step(
        "py3",
        "t: Which version of the SDK are you on?",
        "c: 2.4.1, the latest"
      ),
      step("sig", "c: How do I verify webhook signatures in Go?"),
    ],
    threads: {
      go: { goSdk: "owed" },
      go2: { goSdk: "owed" },
      node1: { nodeBatch: "owed" },
      node2: { nodeTypes: "owed" },
      py1: { py313: "owed" },
      py2: { pyBatch: "owed" },
      py3: { py313: "owed" },
      sig: { goSignature: "owed" },
    },
  },
  {
    loops: {
      folders: "Uploading whole folders",
      limit: "Uploads above 100 MB fail with 413",
      slowUpload: "Uploads are slow",
    },
    name: "imported history, whole conversations at once",
    steps: [
      step(
        "a",
        "c: Hi, uploads above 100MB fail with 413.",
        "t: Hi! That's our current limit. We're raising it to 500MB next month.",
        "c: Great, thanks for letting me know.",
        "c: One more: can I upload folders?",
        "t: Not yet, only single files."
      ),
      step(
        "b",
        "c: 413 payload too large when I send a 200 MB video",
        "t: The limit is 100MB for now, it goes up next month.",
        "c: ok"
      ),
      step(
        "c",
        "c: Would be nice to drop a whole folder in the uploader",
        "c: right now I zip everything"
      ),
      step(
        "d",
        "c: Uploading from São Paulo is painfully slow, 20 minutes for 80MB",
        "t: Could you run a trace to upload.acme.example and send it to us?"
      ),
      step(
        "e",
        "t: Welcome to your trial! Let us know if you need anything.",
        "c: Will do, thanks!"
      ),
    ],
    threads: {
      a: { folders: "current", limit: "current" },
      b: { limit: "current" },
      c: { folders: "owed" },
      d: { slowUpload: "current" },
      e: {},
    },
  },
  {
    loops: {
      french: "Widget in French",
      position: "Widget covers the cookie banner on mobile",
      widgetSpa: "Widget is missing or disappears on the site",
    },
    name: "a concern that gets clearer over time",
    steps: [
      step("a", "c: The widget doesn't show up on our site."),
      step("a", "t: Does it happen on every page?"),
      step(
        "a",
        "c: Only after navigating inside the app. It's Next.js with the app router. A hard refresh brings it back."
      ),
      step(
        "b",
        "c: Chat widget vanishes when users click a link in our Next.js app, comes back after reload."
      ),
      step("c", "c: Can the widget be shown in French?"),
      step(
        "d",
        "c: The widget covers our cookie banner on mobile, can we move it up?"
      ),
      step(
        "b",
        "t: Known issue with client side navigation, a fix is in review.",
        "c: 👍"
      ),
    ],
    threads: {
      a: { widgetSpa: "owed" },
      b: { widgetSpa: "current" },
      c: { french: "owed" },
      d: { position: "owed" },
    },
  },
  {
    loops: {
      double: "Customers are charged twice, or were charged twice",
      refundA: "Refund one of two November payments",
    },
    name: "a bug report that resembles somebody's refund",
    steps: [
      step("a", "c: We were charged twice in November, please refund one."),
      step(
        "b",
        "c: Your billing seems to charge people twice, I see two November payments on my card"
      ),
    ],
    threads: { a: { refundA: "owed" }, b: { double: "owed" } },
  },
  {
    loops: { search: "Search ignores words with a hyphen" },
    name: "withdrawn, then needed again while others still wait",
    raisedAgainOn: ["b"],
    steps: [
      step("a", "c: Search finds nothing when the word has a hyphen in it."),
      step("b", "c: searching for hyphenated words gives zero results"),
      step("b", "c: never mind, ignore that, we renamed our items"),
      step(
        "b",
        "c: Hi again, we do need it after all. Searching hyphenated words still gives nothing, can you fix it?"
      ),
    ],
    threads: { a: { search: "owed" }, b: { search: "owed" } },
  },
  {
    loops: { search: "Search ignores words with a hyphen" },
    name: "withdrawn and needed again within one run",
    raisedAgainOn: ["b"],
    steps: [
      step("a", "c: Search finds nothing when the word has a hyphen in it."),
      step("b", "c: searching for hyphenated words gives zero results"),
      step(
        "b",
        "c: never mind, ignore that, we renamed our items",
        "c: Sorry, we do need it after all. Searching hyphenated words still gives nothing, can you fix it?"
      ),
    ],
    threads: { a: { search: "owed" }, b: { search: "owed" } },
  },
  {
    loops: {
      restore: "Switch exports back on for a workspace after a paid invoice",
      missing: "The export button is missing",
    },
    name: "a bug that turns out to be about one account",
    steps: [
      step("a", "c: The export button is missing."),
      step(
        "a",
        "t: We switched exports off for your workspace by hand because your last invoice is unpaid.",
        "c: It's paid since this morning, please switch exports back on for us."
      ),
      step("b", "c: The export button is missing."),
    ],
    threads: { a: { restore: "owed" }, b: { missing: "owed" } },
  },
];

/** Loops that were closed and come back. */
export const regressionCases: PipelineCase[] = [
  {
    loops: {
      again: "Avatar upload fails, reported by the second customer",
      crop: "Crop an avatar after uploading it",
      first: "Avatar upload fails, reported by the first customer",
    },
    name: "a delivered fix breaks again",
    regressions: { again: "first" },
    steps: [
      step("a", "c: Uploading an avatar fails with 'unsupported media type'."),
      { resolveLoopsOf: "a" },
      step(
        "b",
        "c: I can't upload a profile picture, it says unsupported media type"
      ),
      step("c", "c: Could you let us crop the avatar after uploading it?"),
      step("d", "c: Avatar upload: 'unsupported media type', any image I try"),
    ],
    threads: {
      a: { first: "current" },
      b: { again: "owed" },
      c: { crop: "owed" },
      d: { again: "owed" },
    },
  },
  {
    loops: {
      again: "Weekly digest email is empty, after it was fixed",
      first: "Weekly digest email is empty, the first time",
    },
    name: "the same customer has it again in a new thread",
    regressions: { again: "first" },
    steps: [
      step("a", "c: The weekly digest email arrives without any content."),
      step("a", "t: Fixed, the next one will be complete."),
      { resolveLoopsOf: "a" },
      step("b", "c: This week's digest email is empty again."),
    ],
    threads: { a: { first: "current" }, b: { again: "owed" } },
  },
];
