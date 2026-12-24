# 0025 — One Done status replaces Resolved and Closed

**Status:** Superseded by [ADR 0026](./0026-loop-is-the-unit-of-work.md) **Date:** 2026-12-10 **Amends:** [ADR 0015](./0015-witness-gated-thread-finishing.md) **References:** FRO-228

## Context

ADR 0015 split finished threads into _Resolved_ (the conversation reached an answer) and _Closed_ (it never will). The product audit of 2026-12-03 to 2026-12-07 found that teams on rotation do not keep the two apart, and nothing in the product acted on the difference: both statuses left the working set and both finished the linked external issue.

## Decision

The thread statuses are _Open_ (0), _In progress_ (1), _Done_ (2) and _Duplicated_ (4). _Done_ takes over _Resolved_'s value. _Closed_ (3) is retired: migration `005_merge_closed_into_done` moves existing rows to _Done_, and every write path (`setStatus`, thread create, the Agent's `set_status` gate) rejects 3.

The witness classes from ADR 0015 still apply. All three that can finish a thread now justify _Done_. The reply requirement moves from the destination to the witness: finishing as _Done_ needs a sending reply unless the witness is `abandoned`, because nobody is left to tell.

Records written before the merge (stored Agent proposals and undo receipts) can still hold 3. `fromStoredStatus` maps it to _Done_ when those records are read. User input never goes through it.

## Consequences

- The forward-looking test from ADR 0015 is now the whole definition of _Done_: no further update is owed to the customer.
- The Agent no longer has to choose between two finished outcomes, so the "Closed as a stronger Resolved" failure mode is gone.
- Value 3 stays unused. Reusing it would make old receipts and proposals mean something else.
