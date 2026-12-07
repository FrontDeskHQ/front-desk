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

Every loop has the same parts (`mock-loops.ts`): **subject** (one thread, a group of threads, a PR), **context** (what happened), **now** (what matters now, per status), **history** (the timeline), **ready** (what the Agent prepared), plus links, overdue and the actions.

`DISCLOSURE` in `card-content.ts` decides which of those a collapsed card shows in each status. Only "needs you" carries context, links, the latest history and the draft. Wait time shows only once a loop is past its reply goal (`REPLY_GOAL_HOURS`, a stand-in for real SLAs). Links are phrased for people: "#1851" for one thread, "3 threads" for a group, "by Ana · open 3d · fixes ENG-421" for a PR. Every other status is a receipt: subject plus one line. Full history belongs to the expanded card. Variants render what `cardContent()` returns and nothing more, so they only compete on layout.

Plural subjects: one customer gets an avatar and a name. A group of threads or a PR gets an icon, and the people become a list of companies. A single avatar never stands in for a group.

## Files

| File | What |
|---|---|
| `machine.ts` | States, events, `transition()`, grouping. Pure. |
| `mock-loops.ts` | Mocked loop content (subject, context, now, history, ready) and each loop's initial state. |
| `use-feed.ts` | Runs the machine for every card, the event log, and timers. |
| `card-content.ts` | `DISCLOSURE` and (loop × state) → what the card shows, plus allowed actions. |
| `collapsed-card-variants.tsx` | `QuietRow` (shared by all variants for non-asking statuses) and the five "needs you" layouts. |
| `feed-list.tsx` | Greeting, grouping, sort order, folding. "Needs you" follows the variant's layout; other groups are divided rows. |
| `machine-controls.tsx` | Dev panel: variant switcher, events, jump-to-status, log. Toggled by the "State machine" button in the page header. |

## Status

- Collapsed view: five "needs you" layouts, all built on "Story" (`?variant=story|open|byline|gutter|inline`, or keys 1-5; default `story`). The old "Ask" card sets the most height any of them may take.
- Rejected so far: big-number tiles (reads like a metric), a step tracker on the collapsed card (may fit the expanded view), signals-card clones, always-on wait time (now shown only past the reply goal), raw thread numbers on PR subjects.
- Expanded view: not designed. `EXPAND` works and renders a placeholder.
- Sorting: "Needs you" by priority then longest wait; other groups by longest wait.
