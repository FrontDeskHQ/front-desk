# Feed (prototype)

Route: `/app/feed` (`routes/app/_workspace/_main/feed/index.tsx`).
Spec: `COMPANY/product/agent/feed.md`. All data is mocked.

The feed is a list of **feed cards**. Each card is one loop: something someone is owed that hasn't happened yet. Cards are grouped by where the loop stands for the current user ("Needs you", "Agent's on it", "Snoozed", "Handled by the Agent", "Done by you").

## The rule: everything is a state machine

`machine.ts` is the source of truth. Read it first. It has the transition table at the top.

- A card holds one `CardState` = status (where the loop stands) + view (`collapsed` | `expanded`).
- The UI changes a card only by sending a `CardEvent` through `transition()`. A `null` result means the machine rejects the event.
- Actions on a card come from `card-content.ts` and are filtered by `can()`, so the UI never offers a move the machine rejects.
- Feed groups are derived from status with `groupFor()`. They are never stored.
- Side effects such as the undo-window timer live in `use-feed.ts` and fire ordinary events.
- `force()` in `use-feed.ts` is a dev-only escape hatch for the controls panel. Product UI must not call it.

To change behavior: edit `machine.ts` (table comment and `TRANSITIONS`), then `card-content.ts` if a new action should appear on cards, then this file.

## What a card shows: `DISCLOSURE`

Every loop has the same parts (`mock-loops.ts`): **subject** (one thread, a group of threads, a PR), **context** (what happened), **now** (what matters now, per status), **history** (the timeline), **ready** (what the Agent prepared), **agentLine** (the Agent's own sentence for the needs-you row), plus the actions.

`DISCLOSURE` in `card-content.ts` decides which of those a collapsed card shows in each status. Only "needs you" carries context, the latest history and the draft. Every other status is a receipt: subject plus one line. Full history belongs to the expanded card. `feed-card.tsx` renders what `cardContent()` returns and nothing more.

Plural subjects: in the needs-you row the Agent names the people in its sentence, each as a chip with an avatar. On quiet rows one customer gets an avatar; a group of threads or a PR gets no mark (the stack and PR icons were dropped 2026-12-08). A single avatar never stands in for a group.

## Files

| File | What |
|---|---|
| `machine.ts` | States, events, `transition()`, grouping. Pure. |
| `mock-loops.ts` | Mocked loop content (subject, context, now, history, ready, agentLine) and each loop's initial state. Mock teammates. |
| `use-feed.ts` | Runs the machine for every card, the event log, and timers. |
| `card-content.ts` | `DISCLOSURE` and (loop × state) → what the card shows, plus allowed actions. |
| `feed-card.tsx` | The collapsed card: `NeedsYouRow` (needs you, sending) and `QuietRow` (everything else). |
| `rich-text.tsx` | The Agent's rich text: parses `@{kind:key\|label}` mentions into chips with hover cards; one chip per entity per card. |
| `feed-list.tsx` | Greeting, grouping, sort order, folding. Every group is a divided, cardless list. |
| `machine-controls.tsx` | Dev panel: undo-timer toggle, events, jump-to-status, log. Toggled by the "State machine" button in the page header. |

## Status

- Needs-you row: LOCKED to "Who first + ask" (2026-12-10). Cardless rows split by dividers: one paragraph in the Agent's words, no button, no footer line. The lead opens with the person and says the stakes in words (primary); the ask is a question, and clicking it is the main move (see "The ask" below), e.g. "Priya's whole team at Lumen Health has been locked out since this morning, likely a rotated SSO certificate. Send Priya the fix?" People, companies, teammates, issues and PRs are mention chips; each has a hover card with what the sentence leaves out (company and thread, issue status, PR author and age). One chip per entity per card; repeats read as plain words. No priority marker: the stakes are in the words. Without an Agent line (sending, or a loop that has none) the row falls back to context (muted) + now. The writing rules live in the spec (`COMPANY/product/agent/feed.md`, "How the agent writes a card").
- Why: the feed should read like the Agent talking to you, not a table. Starting with a face makes the column scannable by person, and hover cards hold what the sentence doesn't say.
- Rejected for the needs-you row (two rounds, 2026-12-10; neither round was committed): the previous "Open" lock (muted context, ask, and a footer of pills with title, person and company, several companies as a pill stack; in git history before this change); Headline (the thread title as the main line, too much like a table); To-do and Draft; Ledger; names matched in plain text (missed teammates and PRs, replaced by explicit mentions); a priority margin (a piece of table coming back); a short ask over the story (two levels of hierarchy again); the Agent saying "I" (most personal, but it changes the Agent's voice across the product and repeats over 10+ rows; not decided, revisit as a product-wide voice decision). "Brief", one line of 15 words or fewer with the hover cards carrying the rest (about 49px a row against about 81px), is parked as a possible compact mode for long feeds.
- Rejected before that (pre-"Open"): big-number tiles (read like a metric), a step tracker on the collapsed card (may fit the expanded view), signals-card clones, bordered cards for everything (too heavy), wait time of any kind (removed 2026-12-08), raw thread numbers on PR subjects, and then any muted links on the footer line at all ("#1851", "by Ana · open 3d"; removed 2026-12-08). Four rounds of variants led to "Open"; they're in this branch's git history (`collapsed-card-variants.tsx` before the rename).
- The ask (2026-12-11): no button on the collapsed needs-you row. The ask is the main move itself (`InlineAsk` in `feed-card.tsx`): click it or press Enter. It's marked by a hairline wavy underline set close to the words, the primary text color at 50% at rest, and on hover 60% and a touch thicker (0.75px). It is drawn as a background tile on the ask's span, not as `text-decoration: wavy`: a decoration restarts its phase on every text run and skips inline-blocks, so it broke apart around mention chips (2026-12-12); the ask text stays primary and regular weight, so nothing in the row is muted. Snooze and Not needed are ghost icons on hover. Rows without an Agent line (sending) keep their buttons so Undo stays visible. Why: the blue button was itself the ask, so styling the ask text always fought it (either repeating it or muting it), and a column of blue buttons pulled the eye away from the faces on the left. Rejected: the ask muted, at full weight, in blue, flipped (lead muted), on its own line, in a tinted bar, beside the button, as the button label, as a speech bubble, highlighter, keycap, Agent gradient, a verb column in the margin; a blue wave; bolder SVG waves (unbroken under chips, but busier; the tile we use now is the same hairline as the old decoration); a dotted line that turns wavy on hover.
- Mention chips: a soft pill (faint fill, brighter on hover) so they read as hoverable (2026-12-11). Rejected: underline on hover only (looked like plain text), dotted underline, outline pill (too boxy), medium weight (read as emphasis), link tint (says "navigate", clashes with the blue buttons).
- Expanding: every row is clickable. A click swaps it for the expanded card, a surface frame (border, fill one level above the page, elevation) 12px outside the row; dividers next to it disappear. One card is expanded at a time (`use-feed.ts` collapses the others on `EXPAND`). Clicking its header, or Escape, collapses it. No animation yet.
- Expanded view: LOCKED to "Heading" (2026-12-09), in `expanded-card.tsx`. Top to bottom: the subject title as a heading with the facts as one row of chips under it (priority, people, companies, issue/PR), then the body. Rejected along the way: draft above the details, facts spread across sections, the full history always open, tabs, a side rail. Pieces shared with the collapsed card live in `card-pieces.tsx`.
- Expanded body, needs you: one timeline, past → now → next (2026-12-12). The history (oldest first, folded by importance, not age: the first entry always shows; repeats are one merged entry in the data, "Kai and June asked for an update · 4h–2h ago"; runs of `minor` entries fold where they happened, "1 update from the Agent"; only past 4 rows does the middle fold into "N earlier updates", keeping the first and the latest two. Why: folding by age hid the bug, the PR and the second report on the Slack card and left two "asked for an update" lines) runs into a "now" step: a ring in the primary text color, labeled with where things stand (`now.needsYou`: only what's true now and isn't in the history, no times or causes, empty when the ask says it all) and then the move as an instruction (`agentLine.move`: "Send Priya the fix.", where the collapsed row asks "Send Priya the fix?"), as plain text: no wave, since the draft's Send is the action here. Imperative because the draft that does it sits right below; the collapsed row keeps its question and its wave. The collapsed row's lead isn't repeated: the history above already tells it (2026-12-12). The draft hangs off that step on a dashed rail (it hasn't happened yet), with every move in its footer, main move bottom-right; a group shows "N of M" in the To line. No story paragraph, and history entries marked `drafted` are hidden: the draft is that step. Why: story → history → draft put the history between the Agent's question and your answer, and the expanded card had dropped the question. Rejected: history above the story (a GitHub event opened the card), the Agent's line as the composer's header with history below (history became an appendix), history behind a fact chip (hid the trail). Open: whether the "reported" entries of a group merge into one line.
- Expanded body, every other status: the story, the history, then the moves alone.
- Sorting: "Needs you" by priority then longest wait; other groups by longest wait.
