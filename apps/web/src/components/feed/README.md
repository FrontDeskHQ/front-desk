# Feed

Route: `/app/feed` (`routes/app/_workspace/_main/feed/index.tsx`). Spec: `COMPANY/product/agent/feed.md`. Terms: `CONTEXT.md`.

Every card is one loop that the reader owns, on live data.

## Where a loop stands is computed

`standing.ts` is one function, `standingOf(loop, { now, userId })`. Nothing stores its answer, so a card can't drift from the loop. Checked in this order:

| Standing | When |
|---|---|
| Done, or hidden | Somebody marked it not needed, or it is closed: shown for 7 days, with who did that, also when it was the Agent. A loop you don't own only shows when you were the one who handed it over |
| Sending | A reply has a `sendAt`. Stays under Needs you, with a countdown and Undo |
| Snoozed | `snoozedUntil` is in the future |
| Needs you | `loopAsk` (`packages/schemas/src/loops.ts`) returns a question |
| Agent's on it | Everything else, with a fixed line such as "Waiting on engineering." |

The API makes the same `loopAsk` available to the loop engine, which writes the card for that question. It only asks about messages: send these, or write one. When the loop closes once they are sent (`isClosing`), the question and the button say "and close". Leaving someone out drops it from the button; changing the text drops it from both, once that is saved. "Needs you" is ordered by priority, then by the longest wait.

## What a card says

The Agent writes `loop.card` (`lead`, `ask`, `now`, `move`) at the end of a run. `cardTextOf` uses it only when its `askKey` is the current question's. The key holds the text of the drafts and whether sending them closes the loop, so the words also go when a draft is edited. Otherwise the card shows plain facts, so the Agent's words for one question never sit next to a button that does something else.

The history is `loopHistoryEntry` rows. `history.ts` turns them into lines, merges customers who did the same thing one after the other, and decides by type what folds. It never changes the entries.

## What the reader can do

`moves.ts` has every move, and the API decides whether it is allowed. `lib/optimistic-loops.ts` shows the result before the API answers; Undo is the exception, because only the API knows what it puts back. The reader's own last move has its Undo at the card's top right, or on the row once the loop is done; what the Agent did has one beside its line in the timeline, and on the row when it closed the loop (`undoableEntries`). A reply can't be sent while its thread has a message the Agent hasn't read (`isUnread`).

## Files

| File | What |
|---|---|
| `feed-loop.ts` | What a loop query includes, its types, and the customers and threads of a loop |
| `standing.ts` | Standing, groups and order |
| `card-text.ts` | The card's words: the Agent's, or the plain ones |
| `changes.ts` | How a change to a loop reads |
| `history.ts` | Entries to timeline lines |
| `replies.ts` | The replies a question lets you send, and why one is held |
| `moves.ts` | Every move, with a toast when it fails |
| `times.ts` | "since this morning", "until tomorrow", the snooze options |
| `feed-list.tsx` | Greeting, groups, folding |
| `feed-card.tsx` | The collapsed card: `NeedsYouRow` and `QuietRow` |
| `expanded-card.tsx` | The expanded card: facts, timeline, drafts |
| `draft-composer.tsx` | Writing and sending replies |
| `sending.tsx`, `stopped-note.tsx` | The countdown, and why a reply didn't go out |
| `action-bar.tsx` | Snooze, Assign, Not needed, Undo |
| `rich-text.tsx` | The Agent's text: mentions as chips, times worded when shown |

## Design decisions

What was picked, why, and what was rejected. Names of files and fields are from when it was decided; companies, `use-feed.ts`, `now.needsYou` and `agentLine` came with the prototype's mocked data and are gone.

- Needs-you row: LOCKED to "Who first + ask" (2026-12-10). Cardless rows split by dividers: one paragraph in the Agent's words, no button, no footer line. The lead opens with the person and says the stakes in words (primary); the ask is a question, and clicking it is the main move (see "The ask" below), e.g. "Priya's whole team at Lumen Health has been locked out since this morning, likely a rotated SSO certificate. Send Priya the fix?" People, companies, teammates, issues and PRs are mention chips; each has a hover card with what the sentence leaves out (company and thread, issue status, PR author and age). One chip per entity per card; repeats read as plain words. No priority marker: the stakes are in the words. Without an Agent line (sending, or a loop that has none) the row falls back to context (muted) + now. The writing rules live in the spec (`COMPANY/product/agent/feed.md`, "How the agent writes a card").
- Why: the feed should read like the Agent talking to you, not a table. Starting with a face makes the column scannable by person, and hover cards hold what the sentence doesn't say.
- Rejected for the needs-you row (two rounds, 2026-12-10; neither round was committed): the previous "Open" lock (muted context, ask, and a footer of pills with title, person and company, several companies as a pill stack; in git history before this change); Headline (the thread title as the main line, too much like a table); To-do and Draft; Ledger; names matched in plain text (missed teammates and PRs, replaced by explicit mentions); a priority margin (a piece of table coming back); a short ask over the story (two levels of hierarchy again); the Agent saying "I" (most personal, but it changes the Agent's voice across the product and repeats over 10+ rows; not decided, revisit as a product-wide voice decision). "Brief", one line of 15 words or fewer with the hover cards carrying the rest (about 49px a row against about 81px), is parked as a possible compact mode for long feeds.
- Rejected before that (pre-"Open"): big-number tiles (read like a metric), a step tracker on the collapsed card (may fit the expanded view), signals-card clones, bordered cards for everything (too heavy), wait time of any kind (removed 2026-12-08), raw thread numbers on PR subjects, and then any muted links on the footer line at all ("#1851", "by Ana · open 3d"; removed 2026-12-08). Four rounds of variants led to "Open"; they're in this branch's git history (`collapsed-card-variants.tsx` before the rename).
- The ask (2026-12-11): no button on the collapsed needs-you row. The ask is the main move itself (`InlineAsk` in `feed-card.tsx`): click it or press Enter. It's marked by a hairline wavy underline set close to the words, the primary text color at 50% at rest, and on hover 60% and a touch thicker (0.75px). It is drawn as a background tile on the ask's span, not as `text-decoration: wavy`: a decoration restarts its phase on every text run and skips inline-blocks, so it broke apart around mention chips (2026-12-12); the ask text stays primary and regular weight, so nothing in the row is muted. Snooze and Not needed are ghost icons on hover. Rows without an Agent line (sending) keep their buttons so Undo stays visible. Why: the blue button was itself the ask, so styling the ask text always fought it (either repeating it or muting it), and a column of blue buttons pulled the eye away from the faces on the left. Rejected: the ask muted, at full weight, in blue, flipped (lead muted), on its own line, in a tinted bar, beside the button, as the button label, as a speech bubble, highlighter, keycap, Agent gradient, a verb column in the margin; a blue wave; bolder SVG waves (unbroken under chips, but busier; the tile we use now is the same hairline as the old decoration); a dotted line that turns wavy on hover.
- Mention chips: a soft pill (faint fill, brighter on hover) so they read as hoverable (2026-12-11). Rejected: underline on hover only (looked like plain text), dotted underline, outline pill (too boxy), medium weight (read as emphasis), link tint (says "navigate", clashes with the blue buttons).
- Expanding: every row is clickable. A click swaps it for the expanded card, a surface frame (border, fill one level above the page, elevation) 12px outside the row; dividers next to it disappear. One card is expanded at a time (`use-feed.ts` collapses the others on `EXPAND`). Clicking its header, or Escape, collapses it. No animation yet.
- Expanded view: LOCKED to "Heading" (2026-12-09), in `expanded-card.tsx`. Top to bottom: the subject title as a heading with the facts as one row of chips under it (priority, people, companies, issue/PR), then the body. Rejected along the way: draft above the details, facts spread across sections, the full history always open, tabs, a side rail. Pieces shared with the collapsed card live in `card-pieces.tsx`.
- Expanded body, needs you: one timeline, past → now → next (2026-12-12). The history (oldest first, folded by importance, not age: the first entry always shows; repeats are one merged entry in the data, "Kai and June asked for an update · 4h–2h ago"; runs of `minor` entries fold where they happened, "1 update from the Agent"; only past 4 rows does the middle fold into "N earlier updates", keeping the first and the latest two. Why: folding by age hid the bug, the PR and the second report on the Slack card and left two "asked for an update" lines) runs into a "now" step: a ring in the primary text color, labeled with where things stand (`now.needsYou`: only what's true now and isn't in the history, no times or causes, empty when the ask says it all) and then the move as an instruction (`agentLine.move`: "Send Priya the fix.", where the collapsed row asks "Send Priya the fix?"), as plain text: no wave, since the draft's Send is the action here. Imperative because the draft that does it sits right below; the collapsed row keeps its question and its wave. The collapsed row's lead isn't repeated: the history above already tells it (2026-12-12). The draft hangs off that step on a dashed rail (it hasn't happened yet), with the main move bottom-right in its footer (Snooze, Assign and Not needed sit at the card's top right); a group shows "N of M" in the To line. No story paragraph, and history entries marked `drafted` are hidden: the draft is that step. Why: story → history → draft put the history between the Agent's question and your answer, and the expanded card had dropped the question. Rejected: history above the story (a GitHub event opened the card), the Agent's line as the composer's header with history below (history became an appendix), history behind a fact chip (hid the trail). Open: whether the "reported" entries of a group merge into one line.
- The recipient is fixed (2026-12-28): a reply goes to the customer's own thread, and there is nothing else to pick until other channels exist. It replaces the contact menu below. "Leave out" moved to the strip above the text.
- Draft composer, superseded on 2026-12-16 by "chrome with a sentence" (see `draft-composer.tsx`): "To pills" (2026-12-15). A recipient is a **contact**: one person on one channel (their support thread on Slack/Discord/email, an email address, a Slack DM, a Slack channel, a comment on the PR or issue). The To row has one pill per recipient: avatar, name, channel icon and place ("#1851 on Slack"), ▾. Each pill is its own menu of every contact of the loop's customers and your teammates, grouped by person, so who and where change together. A group keeps one draft per person ("N of M"): the first click on a pill picks whose draft you edit, the next opens its menu; any person can be left out, and the main move follows ("Send all 3" → "Send 2" → "Send to Lena"; "Nudge Ana" → "Nudge Maya"). The editor is the thread reply composer's `EditorInput`: formatting menu on selection, Mod-Enter sends. The footer holds only the main move; Snooze, Assign and Not needed are ghost icons with tooltips at the card's top right, on the title's line (`CardMoves`, every status). Recipient changes stay inside the expanded card; the collapsed row's "Sending to…" still reads the Agent's pick. Why: the old composer never said where a message went, had no formatting, and its recipients were fixed; teammate nudges had no destination at all. Rejected: a sentence above the editor ("Reply to Priya Nair in #1851, #lumen-support on Slack", ‹ 1 of 3 › for groups) and the destination beside the Send button (a one-person draft then shows nothing above the text); separate "To" and "via" controls (allow nonsense pairs, like a customer over GitHub).
- Expanded body, every other status: the story, the history, then the moves alone.
- Sorting: "Needs you" by priority then longest wait; other groups by longest wait.
