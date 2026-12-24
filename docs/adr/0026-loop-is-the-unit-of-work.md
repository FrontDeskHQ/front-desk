# 0026 — The loop is the unit of work; threads carry no workflow state

**Status:** Accepted (loops, concerns and computed thread status built; resolutions and merging not yet) **Date:** 2026-12-17 **Supersedes:** [ADR 0025](./0025-one-done-status.md); the thread-finishing parts of [ADR 0015](./0015-witness-gated-thread-finishing.md)

## Context

FrontDesk is being rebuilt around closing support loops. Until now the thread was the unit of everything: status, assignee, labels, priority, issue and PR links, and the Agent's read all lived on it. A support person doesn't think in threads, though. Five customers reporting the CSV export timeout across five threads, one Linear issue and one PR are *one thing* in their head, and that thing is what gets worked on and closed. Keeping state on the thread meant that thing existed nowhere, so the fix could ship while three of the five customers never heard about it.

## Decision

A [loop](../../CONTEXT.md#loop) is one thing the team has to resolve for customers, together with every thread waiting on it. The loop holds the work:
- ownership, labels, priority and snoozing
- links to external issues and pull requests
- resolution and blocker
- each concern's owed or current state

Threads and loops are many-to-many. A thread is in a loop for each concern on it, and in none while no customer has raised anything. A thread is only a conversation in one channel, with no status of its own: it is open while any of its loops is open.

A loop closes only when it is resolved *and* every concern in it is current: the people in its thread have been told. This is the forward-looking test that ADR 0025 gave thread _Done_, moved to the loop.

Who is responsible for telling each thread, and whose name a message goes out under, are workspace-wide rules computed when needed, not stored facts. Today both are the loop owner, and they can change without migrating data or reworking the pipelines.

## Considered options

- **Loop as a per-customer obligation** ("we owe Priya an update"): splits what a person sees as one bug into many debts and needs a separate "cause" object to glue them back together.
- **Loop as a thread's live state**: can't hold two asks in one thread or one fix owed to many customers.
- **Loops as an overlay on threads that keep their own status**: two status systems that drift apart.

## Consequences

- Thread status (_Open_, _In progress_, _Done_, _Duplicated_) and the thread-level witness are retired. "Duplicate thread" becomes "threads that share a loop".
- The Agent works in two pipelines: a thread pipeline (placing each thread's concerns in loops) feeding a loop pipeline (everything else, with all of the loop's threads in view). How linked issue and PR changes affect a loop is left to the pipeline design.
- Engineering state never creates a customer debt by itself: a linked issue reopening does not reopen a loop.
