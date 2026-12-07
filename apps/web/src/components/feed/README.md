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

To change behavior: edit `machine.ts` (table comment and `nextStatus`), then `card-content.ts` if a new action should appear on cards, then this file.

## Files

| File | What |
|---|---|
| `machine.ts` | States, events, `transition()`, grouping. Pure. |
| `mock-loops.ts` | Mocked loop content and each loop's initial state. |
| `use-feed.ts` | Runs the machine for every card, the event log, and timers. |
| `card-content.ts` | (loop × state) → headline, note, allowed actions. Shared by all variants. |
| `collapsed-card-variants.tsx` | The five collapsed-card layouts behind one `FeedCard`. Five different formats on the app's tokens and primitives; `VARIANT_STACK` tells the list how to lay each one out (stack, divided, grid). |
| `feed-list.tsx` | Signals-style layout: greeting, "needs you" count, then grouping, sort order, folding. |
| `machine-controls.tsx` | Dev panel: variant switcher, events, jump-to-status, log. Toggled by the "State machine" button in the page header. |

## Status

- Collapsed view: five variants under comparison (`?variant=ledger|stepper|stream|ready|tiles`, or keys 1-5; default `ledger`).
- Expanded view: not designed. `EXPAND` works and renders a placeholder.
- Sorting: "Needs you" by priority then longest wait; other groups by longest wait.
