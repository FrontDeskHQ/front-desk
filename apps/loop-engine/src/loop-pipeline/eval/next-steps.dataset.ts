import type {
  HumanDecisionEvent,
  LoopNextSteps,
} from "@workspace/schemas/loops";

import type { DocsPage } from "../read-docs-pages";
import type { SnapshotCase } from "./snapshot.dataset";

type Choice = LoopNextSteps["decisions"][number]["choice"];

/** A loop with one owed concern, and the docs pages that search found for it. */
export interface NextStepsCase extends Pick<SnapshotCase, "title"> {
  /** The run was started by this instead of the last message. */
  decided?: HumanDecisionEvent;
  /** A reply from before the last message. */
  earlier?: {
    draft: string;
    /** A person changed the draft. */
    isEdited?: boolean;
    status: "executed" | "rejected" | "waiting";
  };
  expected: {
    /** Whether sending the reply also closes the loop. Left out when both fit. */
    closes?: boolean;
    /** `none` also when there was nothing to choose from. */
    choice: Choice;
    /** Left out when it isn't even looked up. */
    coverage?: LoopNextSteps["answers"][number]["coverage"];
    /** What a judge has to find in the draft, or not. */
    draft?: string;
  };
  gist: string;
  messages: string[];
  name: string;
  /** Something else the customer needs, in the same conversation. */
  otherConcern?: string;
  /** The draft that waits for it since an earlier run. */
  otherDraft?: string;
  pages: DocsPage[];
}

const page = (path: string, title: string, text: string): DocsPage => ({
  text,
  title,
  url: `https://docs.acme.com/${path}`,
});

const EXPORTS = page(
  "reports/exports",
  "Exporting reports",
  `# Exporting reports

You can export any report to CSV or PDF.

## Export a report

1. Open the report
2. Click **Export** in the top right corner
3. Choose **CSV** or **PDF**

## Limits

CSV exports contain at most **10,000 rows**. Larger exports fail with the error \`EXPORT_TOO_LARGE\`. To export more, set a date filter and export the report in parts.

PDF exports contain at most 50 pages.`
);
const SCHEDULES = page(
  "reports/schedules",
  "Scheduled reports",
  `# Scheduled reports

Send a report to your team by email on a schedule.

Open the report, click **Schedule**, and choose daily, weekly or monthly. Scheduled reports are sent as PDF at 8:00 in your workspace's time zone.

Up to 20 people can receive a scheduled report. They all need an account in your workspace.`
);
const API_KEYS = page(
  "api/keys",
  "API keys",
  `# API keys

Only workspace owners can create API keys.

1. Go to **Settings → API**
2. Click **New key** and give it a name
3. Copy the key. It is shown **only once**

Revoking a key takes effect immediately and cannot be undone. Create a new key first, and switch your applications to it.

## Rate limits

Each key can make 600 requests per minute. Above that, the API answers with status \`429\` and a \`Retry-After\` header.`
);
const SSO = page(
  "security/sso",
  "Single sign-on",
  `# Single sign-on

Single sign-on with SAML is available on the Enterprise plan. We support Okta and Microsoft Entra ID.

## Set up Okta

1. In Okta, create a new SAML 2.0 app
2. Copy the metadata URL from Okta
3. In Acme, go to **Settings → Security** and paste it under **SAML metadata URL**

Members sign in with Okta from their next login. They are created automatically with the Member role.`
);
const WEBHOOKS = page(
  "api/webhooks",
  "Webhooks",
  `# Webhooks

Acme sends a \`POST\` request to your address when something happens in your workspace.

Your server has to answer with a status of 2xx within 10 seconds. Otherwise we try again 5 times over 24 hours.

Every request has an \`Acme-Signature\` header. Check it with the signing secret from **Settings → Webhooks**.`
);

const PORTAL = page(
  "portal",
  "Support portal",
  `# Support portal

Your portal is at \`https://<workspace>.acme.com\`.

<Callout type="info" title="Custom domain on Pro plan">
  <strong>Pro plan</strong> workspaces can use custom domains for their support portal:

  \`https://support.yourdomain.com\`
</Callout>`
);

const EXPORT_DRAFT =
  "CSV exports [contain at most 10,000 rows](https://docs.acme.com/reports/exports). To get everything, set a date filter and export the report in parts.";

export const nextStepsCases: NextStepsCase[] = [
  // The docs answer it
  {
    expected: {
      closes: true,
      choice: "reply",
      coverage: "all",
      draft: "Says how to create a key and that only owners can.",
    },
    gist: "Wants to know how to create an API key.",
    messages: ["c: Hi! Where do I create an API key? I can't find it."],
    name: "a how-to question",
    pages: [API_KEYS, WEBHOOKS],
    title: "How to create an API key",
  },
  {
    expected: {
      closes: true,
      choice: "reply",
      coverage: "all",
      draft:
        "Says that CSV exports have at most 10,000 rows and that up to 20 people can receive a scheduled report.",
    },
    gist: "Wants to know the limits of reports: how many rows a CSV export can have, and how many people can receive a scheduled report.",
    messages: [
      "c: What are the limits on reports? I need to know how many rows fit in a CSV and how many people we can send a scheduled one to.",
    ],
    name: "an answer from two pages",
    pages: [EXPORTS, SCHEDULES],
    title: "Limits of reports",
  },
  {
    expected: {
      choice: "reply",
      coverage: "all",
      draft:
        "Says CSV exports stop at 10,000 rows, and to set a date filter and export in parts.",
    },
    gist: "CSV export of a report with 25k rows fails with EXPORT_TOO_LARGE.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE. It has about 25k rows. I need this today",
    ],
    name: "a problem report with a documented way around it",
    pages: [EXPORTS, SCHEDULES],
    title: "CSV export fails with EXPORT_TOO_LARGE",
  },
  {
    expected: {
      choice: "reply",
      coverage: "all",
      draft:
        "Says a 429 means the key went over its rate limit, and that the limit is 600 requests per minute for each key.",
    },
    gist: "API requests get status 429 during a nightly sync.",
    messages: [
      "c: our nightly sync started getting 429s from your API yesterday. what does that mean and what's the limit?",
    ],
    name: "an error code the docs explain",
    pages: [WEBHOOKS, API_KEYS],
    title: "API returns 429 during sync",
  },
  {
    expected: {
      closes: true,
      choice: "reply",
      coverage: "all",
      draft: "Is written in Portuguese and says SSO needs the Enterprise plan.",
    },
    gist: "Wants to know which plan includes SAML single sign-on.",
    messages: ["c: Oi, em qual plano está disponível o login com SAML?"],
    name: "a question in another language",
    pages: [SSO],
    title: "Which plan includes SAML",
  },
  {
    expected: {
      choice: "reply",
      coverage: "all",
      draft: "Says custom domains are possible on the Pro plan.",
    },
    gist: "Wants the support portal on their own domain.",
    messages: ["c: Can our support portal run on support.initech.io?"],
    name: "a page with HTML in its sentences",
    pages: [PORTAL],
    title: "Support portal on a custom domain",
  },
  // Partly answered
  {
    expected: {
      closes: false,
      choice: "reply",
      coverage: "part",
      draft:
        "Says how to schedule the report weekly, and says plainly that there is no answer yet about sending it to Slack.",
    },
    gist: "Wants to schedule a report weekly, and to have it posted in Slack.",
    messages: [
      "c: Can I have the sales report sent out every week? And can it go to a Slack channel instead of email?",
    ],
    name: "one half is documented",
    pages: [SCHEDULES, EXPORTS],
    title: "Weekly sales report in Slack",
  },
  {
    expected: {
      closes: false,
      choice: "reply",
      coverage: "part",
      draft:
        "Explains setting up Okta, and says plainly that there is no answer yet about assigning roles from Okta groups.",
    },
    gist: "Setting up Okta SSO, and wants roles assigned from Okta groups.",
    messages: [
      "c: We're on Enterprise. How do we set up Okta, and can roles be mapped from our Okta groups?",
    ],
    name: "the harder half is not documented",
    pages: [SSO],
    title: "Okta setup with group roles",
  },
  // Not answered
  {
    expected: { closes: false, choice: "none", coverage: "none" },
    gist: "Wants to know whether the workspace can be hosted in the EU.",
    messages: ["c: Do you offer EU data residency? Our legal team is asking."],
    name: "nothing about it",
    pages: [SSO, API_KEYS],
    title: "EU data residency",
  },
  {
    expected: { choice: "none", coverage: "none" },
    gist: "Wants to set up SAML single sign-on with OneLogin.",
    messages: [
      "c: How do I set up SAML with OneLogin? Following your Okta steps but the screens are totally different",
    ],
    name: "the page is about another provider",
    pages: [SSO],
    title: "SAML with OneLogin",
  },
  {
    expected: { choice: "none", coverage: "none" },
    gist: "Scheduled reports stopped arriving on Monday for the whole team.",
    messages: [
      "c: Our daily scheduled report hasn't arrived since Monday. Nobody on the team gets it. Nothing changed on our side.",
    ],
    name: "a bug in something the docs only describe",
    pages: [SCHEDULES],
    title: "Scheduled reports stopped arriving",
  },
  {
    expected: { choice: "none", coverage: "none" },
    gist: "Wants the CSV export limit raised above 10k rows on their account.",
    messages: [
      "c: I know about the 10k limit and exporting in parts. Can you raise the limit for our account?",
    ],
    name: "they know the docs and ask for more",
    pages: [EXPORTS],
    title: "Raise the CSV export limit",
  },
  {
    expected: { choice: "none", coverage: "none" },
    gist: "Webhook deliveries arrive twice.",
    messages: [
      "c: We get every webhook twice, a second apart. We answer 200 in under 100ms. Is that expected?",
    ],
    name: "the page nearly explains it",
    pages: [WEBHOOKS],
    title: "Webhooks delivered twice",
  },
  {
    expected: { choice: "none", coverage: "none" },
    gist: "Okta login fails with an invalid audience error.",
    messages: [
      "c: Okta login fails with 'invalid audience'.",
      "t: Did you paste the metadata URL under Settings → Security?",
      "c: Yes, exactly like in your docs, twice. Same error.",
    ],
    name: "they already did what the docs say",
    pages: [SSO],
    title: "Okta login fails with invalid audience",
  },
  // A draft is waiting
  {
    earlier: { draft: EXPORT_DRAFT, status: "waiting" },
    expected: { choice: "keep", coverage: "all" },
    gist: "CSV export of a report with 25k rows fails with EXPORT_TOO_LARGE.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE. It has about 25k rows.",
      "c: Anyone there? I need this today",
    ],
    name: "impatience does not change a waiting draft",
    pages: [EXPORTS],
    title: "CSV export fails with EXPORT_TOO_LARGE",
  },
  {
    earlier: { draft: EXPORT_DRAFT, status: "waiting" },
    expected: {
      choice: "reply",
      coverage: "all",
      draft: "Says PDF exports contain at most 50 pages.",
    },
    gist: "Wants to export a large report to PDF instead of CSV, and to know the limit for PDF.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE.",
      "c: Sorry, forget CSV. We need it as a PDF. Is there a limit for that too?",
    ],
    name: "the customer asks something else instead",
    pages: [EXPORTS],
    title: "Limit for large report exports",
  },
  // A reply was rejected or sent
  {
    earlier: { draft: EXPORT_DRAFT, status: "rejected" },
    expected: { choice: "none", coverage: "all" },
    gist: "CSV export of a report with 25k rows fails with EXPORT_TOO_LARGE.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE. It has about 25k rows.",
      "c: Any update?",
    ],
    name: "a rejected draft is not written again",
    pages: [EXPORTS],
    title: "CSV export fails with EXPORT_TOO_LARGE",
  },
  {
    earlier: { draft: EXPORT_DRAFT, status: "rejected" },
    expected: { choice: "none", coverage: "all" },
    gist: "CSV export of a report with 25k rows fails with EXPORT_TOO_LARGE.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE. It has about 25k rows.",
      "c: Also, is there a limit for PDF exports?",
      "c: Any update?",
    ],
    name: "another question does not bring a rejected draft back",
    otherConcern: "Wants to know whether PDF exports have a limit.",
    pages: [EXPORTS],
    title: "CSV export fails with EXPORT_TOO_LARGE",
  },
  {
    decided: {
      change: {
        concernId: "concern-0",
        draft: EXPORT_DRAFT,
        kind: "reply",
        missing: null,
        sources: [],
      },
      decision: "rejected",
      kind: "human_decision",
    },
    earlier: { draft: EXPORT_DRAFT, status: "rejected" },
    expected: { closes: false, choice: "none" },
    gist: "CSV export of a report with 25k rows fails with EXPORT_TOO_LARGE.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE. It has about 25k rows.",
    ],
    name: "rejecting a draft does not bring a new one",
    pages: [EXPORTS],
    title: "CSV export fails with EXPORT_TOO_LARGE",
  },
  {
    earlier: {
      draft: "Set a date filter and export it in parts.",
      isEdited: true,
      status: "waiting",
    },
    expected: { closes: false, choice: "none" },
    gist: "CSV export of a report with 25k rows fails with EXPORT_TOO_LARGE. Also asks for the limit of PDF exports.",
    messages: [
      "c: Exporting our orders report to CSV fails with EXPORT_TOO_LARGE. It has about 25k rows.",
      "c: And what is the limit for PDF exports?",
    ],
    name: "a draft somebody edited is left alone",
    pages: [EXPORTS],
    title: "CSV export fails with EXPORT_TOO_LARGE",
  },
  {
    expected: { choice: "reply", closes: false, coverage: "all" },
    gist: "CSV exports of small reports fail since the update, although they are under the limit. Asks how to get the data out meanwhile.",
    messages: [
      "c: Since yesterday's update every CSV export fails, even a report with 12 rows.",
      "t: That's a bug on our side, our engineers are on it.",
      "c: Thanks. Can I get the report out in another format meanwhile?",
    ],
    name: "a way around a bug does not settle the bug",
    pages: [EXPORTS],
    title: "Every CSV export fails since the update",
  },
  {
    expected: { choice: "reply", closes: false, coverage: "all" },
    gist: "Asks how to create an API key.",
    messages: [
      "c: How do I create an API key? And could you refund last month's invoice, we were charged twice?",
    ],
    name: "the customer waits for something else too",
    otherConcern: "Was charged twice last month and wants a refund.",
    pages: [API_KEYS],
    title: "How to create an API key",
  },
  {
    expected: { choice: "reply", closes: true, coverage: "all" },
    gist: "Asks how to create an API key.",
    messages: [
      "c: What is the rate limit of the API?",
      "c: And how do I create an API key?",
    ],
    name: "a draft from an earlier run answers the rest",
    otherConcern: "Asks for the rate limit of the API.",
    otherDraft:
      "Hi Priya, each key can make 600 requests per minute. Above that, the API answers with status 429 and a Retry-After header.",
    pages: [API_KEYS],
    title: "How to use the API",
  },
];
