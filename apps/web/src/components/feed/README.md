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

Every loop has the same parts (`mock-loops.ts`): **subject** (one thread, a group of threads, a PR), **context** (what happened), **now** (what matters now, per status), **history** (the timeline), **ready** (what the Agent prepared), plus the actions.

`DISCLOSURE` in `card-content.ts` decides which of those a collapsed card shows in each status. Only "needs you" carries context, the latest history and the draft. Every other status is a receipt: subject plus one line. Full history belongs to the expanded card. `feed-card.tsx` renders what `cardContent()` returns and nothing more.

Plural subjects: one customer gets an avatar, shown next to their name in the footer line. A group of threads or a PR gets no mark (the stack and PR icons were dropped 2026-12-08), and the people become a stack of company pills. A single avatar never stands in for a group.

## Files

| File | What |
|---|---|
| `machine.ts` | States, events, `transition()`, grouping. Pure. |
| `mock-loops.ts` | Mocked loop content (subject, context, now, history, ready) and each loop's initial state. |
| `use-feed.ts` | Runs the machine for every card, the event log, and timers. |
| `card-content.ts` | `DISCLOSURE` and (loop × state) → what the card shows, plus allowed actions. |
| `feed-card.tsx` | The collapsed card: `NeedsYouRow` (needs you, sending) and `QuietRow` (everything else). |
| `feed-list.tsx` | Greeting, grouping, sort order, folding. Every group is a divided, cardless list. |
| `machine-controls.tsx` | Dev panel: undo-timer toggle, events, jump-to-status, log. Toggled by the "State machine" button in the page header. |

## Status

- Collapsed view: LOCKED to "Open" (2026-12-07). Cardless rows split by dividers: one paragraph (muted "what happened", then the ask), and a footer line with the subject and actions. The footer facts are pills, all primary text, nothing muted: title, then (avatar) person, then (org avatar) company. Avatars in pills are `sm` (12px) to match the xs text. Several companies (groups, PRs) become a pill stack: the first in front, each next one tucked 10px under the one before with a small shadow from the pill in front, every pill as wide as its name, spreading apart on hover. Four rounds of variants led here; they're in this branch's git history (`collapsed-card-variants.tsx` before the rename) if you need to look back.
- Rejected along the way: big-number tiles (read like a metric), a step tracker on the collapsed card (may fit the expanded view), signals-card clones, bordered cards for everything (too heavy), wait time of any kind (removed 2026-12-08), raw thread numbers on PR subjects, and then any muted links on the footer line at all ("#1851", "by Ana · open 3d"; removed 2026-12-08).
- Expanding: every row is clickable. A click swaps it for the expanded card, a surface frame (border, fill one level above the page, elevation) 12px outside the row; dividers next to it disappear. One card is expanded at a time (`use-feed.ts` collapses the others on `EXPAND`). Clicking its header, or Escape, collapses it. No animation yet.
- Expanded view: LOCKED to "Heading" (2026-12-09), in `expanded-card.tsx`. Top to bottom: the subject title as a heading with the facts as one row of chips under it (priority, people, companies, issue/PR); the story; the history folded to its latest two entries ("N more updates" shows the rest); then the action part, always last: the draft with every move in its footer, main move bottom-right. Rejected along the way: draft above the details, facts spread across sections, the full history always open, tabs, a side rail. Pieces shared with the collapsed card live in `card-pieces.tsx`.
- Sorting: "Needs you" by priority then longest wait; other groups by longest wait.
