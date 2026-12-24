/** Gists of the loops one busy workspace has open, by loop. */
export const searchCorpus: Record<string, string> = {
  accents: "Search for 'cafe' does not find 'café'.",
  adminHowTo: "Asks how to promote a user to admin.",
  androidPush: "Push notifications never arrive on Android.",
  apiSlow: "The API answers in more than 5 seconds during peak hours.",
  api503: "All API calls fail with 503 Service Unavailable since this morning.",
  auditExport: "Asks whether the audit log can be exported through the API.",
  batchPython: "The Python SDK raises a timeout on batch uploads.",
  billingVat: "The VAT number is missing on invoices.",
  brandColors: "Asks to change the widget colors to match their brand.",
  checkoutSafari:
    "The checkout page is blank on Safari 17 with 'ReferenceError: structuredClone'.",
  chunkLoad:
    "The dashboard stays blank after an update with ERR_CHUNK_LOAD_FAILED.",
  corsLocal:
    "Requests from localhost are blocked by CORS when using the browser SDK.",
  csvAccents: "CSV export replaces accented characters with question marks.",
  csvOrder: "CSV export has its columns in the wrong order.",
  csvTimeout: "CSV export of a report with more than 10,000 rows times out.",
  customDomain:
    "The certificate for a custom domain stays pending and visitors see a TLS warning.",
  customRoles: "Asks for custom roles with limited permissions.",
  darkMode: "Asks for a dark mode in the dashboard.",
  deployKeys: "Asks how to use different API keys for staging and production.",
  dpa: "Asks for a signed data processing agreement.",
  duplicateSlack: "Slack notifications arrive twice since Monday.",
  duplicateWebhook:
    "Every webhook event is delivered twice with the same event id.",
  emailSpam: "Invoice emails land in the spam folder.",
  euData: "Asks whether data can be stored in the EU.",
  excel: "Asks for exports in Excel format.",
  githubSync: "Issues closed on GitHub stay open in the app.",
  goSdk: "Asks for an official Go SDK.",
  importUtf16: "CSV import fails at 99% when the file is UTF-16.",
  invites: "Invited teammates never receive the invitation email.",
  iosAttachments: "The iOS app crashes when opening an attachment.",
  iosLaunch: "The iOS app crashes right after launch on iOS 18.",
  keyRotation: "Asks how to rotate an API key without downtime.",
  mobileLogout: "The mobile app signs users out every hour.",
  nodeTypes: "The Node SDK types mark an optional field as required.",
  oktaAudience:
    "SSO login through Okta fails with 'SAML assertion audience mismatch'.",
  onPrem: "Asks for a self-hosted version.",
  pagination:
    "Listing events with a cursor returns the same page again after 1,000 items.",
  pdfColumn: "The last column is cut off when a report is exported to PDF.",
  pricingSeats: "Asks whether read-only users count as paid seats.",
  python313: "The Python SDK can't be imported on Python 3.13.",
  resetExpired: "The password reset link says it has expired right away.",
  retention: "Asks how long deleted data is kept in backups.",
  samlFeature: "Asks for SAML single sign-on.",
  schedule: "Asks for reports to be exported automatically on a schedule.",
  scim: "Asks for SCIM user provisioning.",
  searchHyphen: "Search finds nothing for words with a hyphen.",
  searchLimit: "Asks what the rate limit of the /v1/search endpoint is.",
  signatureGo: "Asks how to verify webhook signatures in Go.",
  terraform: "Asks for a Terraform provider.",
  timezone: "Charts group events by UTC instead of the workspace's time zone.",
  twoFactor: "Two-factor codes are rejected at login.",
  upload413: "Uploads above 100 MB fail with 413.",
  uploadBrazil: "Uploads of large files are very slow from Brazil.",
  usageMeter: "The usage page shows zero requests although the API is in use.",
  webhook401:
    "Webhook deliveries fail with 401 after rotating the signing secret.",
  webhookRetries: "Webhook retries stop after the first failure.",
  widgetSpa: "The chat widget disappears after navigating in a Next.js app.",
};

/** Another customer's wording, and the loop it should bring up. */
export const searchCases: { loop: string; query: string }[] = [
  {
    loop: "accents",
    query: "Typing names without the umlaut gives no results.",
  },
  {
    loop: "androidPush",
    query: "No alerts on a Pixel phone, although permissions are on.",
  },
  {
    loop: "api503",
    query: "Every endpoint is down and returns 'service unavailable'.",
  },
  {
    loop: "auditExport",
    query:
      "Security needs to pull the activity history into Splunk automatically.",
  },
  {
    loop: "batchPython",
    query:
      "Sending 5,000 records at once with the pip package ends in ReadTimeoutError.",
  },
  {
    loop: "billingVat",
    query: "Accounting rejects the bill because our tax id isn't on it.",
  },
  {
    loop: "brandColors",
    query: "Would like to style the chat bubble in our own blue.",
  },
  {
    loop: "checkoutSafari",
    query: "White screen when paying from an older Mac browser.",
  },
  {
    loop: "chunkLoad",
    query:
      "The console shows a failed script chunk and nothing renders since the release.",
  },
  {
    loop: "corsLocal",
    query:
      "'No Access-Control-Allow-Origin header' while developing on port 3000.",
  },
  {
    loop: "csvAccents",
    query: "Names like José turn into Jos? in the spreadsheet download.",
  },
  {
    loop: "csvOrder",
    query:
      "The downloaded table doesn't keep the column arrangement of the screen.",
  },
  {
    loop: "csvTimeout",
    query: "Downloading a big report as a spreadsheet never finishes.",
  },
  {
    loop: "customDomain",
    query:
      "help.ourcompany.example shows 'connection not secure' two days after adding the DNS record.",
  },
  {
    loop: "customRoles",
    query: "Contractors should see tickets but not billing.",
  },
  { loop: "darkMode", query: "The white background hurts my eyes at night." },
  {
    loop: "duplicateWebhook",
    query: "Our order handler runs two times for each event you send.",
  },
  {
    loop: "duplicateSlack",
    query: "The bot posts the same message in the channel two times.",
  },
  { loop: "emailSpam", query: "Gmail flags your receipts as junk." },
  {
    loop: "euData",
    query: "Is hosting in Frankfurt possible for GDPR reasons?",
  },
  { loop: "excel", query: "Can we download the report as .xlsx?" },
  {
    loop: "githubSync",
    query:
      "The linked ticket doesn't change when the developer closes theirs in the repo.",
  },
  {
    loop: "importUtf16",
    query:
      "Uploading a contact list exported from an old Windows tool stops right before the end.",
  },
  { loop: "invites", query: "Colleagues I add to the workspace get no mail." },
  {
    loop: "iosAttachments",
    query: "Tapping a PDF in a conversation closes the iPhone app.",
  },
  {
    loop: "keyRotation",
    query:
      "What's the safe way to replace a leaked secret token in production?",
  },
  {
    loop: "mobileLogout",
    query: "I have to enter my password on my phone again and again.",
  },
  {
    loop: "oktaAudience",
    query:
      "Company sign-in broken: the identity provider's response has an invalid audience.",
  },
  { loop: "onPrem", query: "Can we run it in our own Kubernetes cluster?" },
  {
    loop: "pagination",
    query: "next_cursor loops forever when fetching all records.",
  },
  { loop: "pdfColumn", query: "La última columna sale cortada en el PDF." },
  { loop: "pricingSeats", query: "Do viewers cost extra?" },
  {
    loop: "python313",
    query:
      "ImportError: cannot import name 'Mapping' from 'collections' after upgrading the interpreter.",
  },
  {
    loop: "resetExpired",
    query:
      "Clicked the link to choose a new password within a minute and it was already invalid.",
  },
  {
    loop: "retention",
    query: "After we erase a customer, when is the data really gone?",
  },
  {
    loop: "schedule",
    query: "Get the weekly numbers by email without clicking anything.",
  },
  {
    loop: "scim",
    query:
      "People who leave the company should lose access automatically through Okta.",
  },
  {
    loop: "searchLimit",
    query: "How many lookups per minute before we get a 429?",
  },
  {
    loop: "signatureGo",
    query:
      "HMAC of the payload never matches the header in our Golang service.",
  },
  {
    loop: "terraform",
    query:
      "We manage everything as code and want to create workspaces from HCL.",
  },
  {
    loop: "timezone",
    query: "Events from Tuesday evening in New York show up on Wednesday.",
  },
  {
    loop: "twoFactor",
    query: "The six digits from my authenticator app are never accepted.",
  },
  {
    loop: "upload413",
    query: "'Payload too large' when sending a 150 MB video.",
  },
  {
    loop: "usageMeter",
    query: "Statistics say we made no calls this month, which can't be right.",
  },
  {
    loop: "webhook401",
    query:
      "Our endpoint rejects your events as unauthorized since we changed the signing key.",
  },
  {
    loop: "webhookRetries",
    query:
      "If our server is down for a second, the event is lost and never sent again.",
  },
  {
    loop: "widgetSpa",
    query:
      "The support bubble is gone after clicking an internal link in our React app.",
  },
];
