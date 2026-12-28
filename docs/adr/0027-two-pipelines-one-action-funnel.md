# 0027 — Two pipelines, one action funnel

**Status:** Accepted (thread pipeline built, loop pipeline has all four blocks, for changes to the loop itself, to who is owed, and replies from the docs) **Date:** 2026-12-18 **Builds on:** [ADR 0026](./0026-loop-is-the-unit-of-work.md)

## Context

ADR 0026 made the [loop](../../CONTEXT.md#loop) the unit of work and split the Agent into a thread pipeline and a loop pipeline, leaving their shape open. The old pipeline ran once per thread and produced a single thread read: one current position, replaced wholesale on every re-read. In a loop with twelve customers that breaks. A message from one customer would throw away the pending draft for another. Some changes (labels) were applied in passing while others were proposed, so there was more than one route by which the Agent changed things. Issue and PR state was meant to map onto thread status by rules, and engineering state turned out to be too fuzzy for that.

## Decision

Both pipelines run the same four blocks of work:

1. **Trigger.** Events start a run. A run has a list of triggering events: new events join it while it is queued, and queue the next run once it has started. A loop has one run at a time. Thread runs are triggered by messages, inbound and outbound. Loop runs are triggered by concerns attached, follow-ups, outbound messages about a concern the customer is then current on, a fixed set of linked-work changes, timers, human changes, and candidate events from a matcher that proposes new issues and PRs to plausible loops.
2. **Snapshot.** The run builds its current belief about the thread's concerns or about the loop (resolution, blocker, who is owed, title, labels, priority). Resolution and blocker are the Agent's judgment, with linked work as evidence, not as a verdict. The snapshot changes nothing, is internal to the run, and is recorded for debugging.
3. **Propose.** Everything that would change state or reach anyone becomes an action, with no exceptions: drafts to customers or teammates, nudges, setting resolution, blocker, labels, priority or title, marking concerns owed, linking, merging, splitting, and placing concerns. Actions live separately. A later run updates or withdraws only the actions its evidence affects. An action can depend on another.
4. **Execute.** Deterministic action gates drop unsafe actions, which are recorded and never shown to a human. The remaining actions run, except those that leave the team, and merges, splits and moves between existing loops: they follow the autonomy settings, so the Agent executes them or they wait for a human (changed on 2026-12-28, see below). No concern ever waits outside a loop. Real state changes only through executed actions, or through a human acting directly. The run is recorded across all four blocks.

Human interventions (edits, direct actions, rejections) are recorded and respected by the Agent's judgment, not by hard pins. A run builds on a human's edit instead of replacing it. The Agent can go against a human's choice only on good new evidence.

Timers are fixed product rules, not chosen by the Agent.

### Two halves of propose (2026-12-27)

Propose asks two questions about the same snapshot, and puts the answers in one list for execute.

- **Are the records right?** Title, labels, priority, blocker, who is owed and the resolution are compared with what the loop says. An action changes only with cause.
- **What should happen next?** The next steps that move the loop towards being resolved. It finds out what can be done, decides, and prepares what it chose. One decision weighs every possible step together, also when a loop has several customers. Code decides which options there are, so the decision can't bring back a rejected reply that nobody asked about again.

They are apart because they compare differently. A priority is the same or it isn't. A reply is worded differently every time, so comparing a fresh one with the one that waits would find a conflict on every run.

### What a person decides (2026-12-28)

- **A reply is sent, not accepted.** It waits five seconds, in which the person can still stop it, and then goes through the action gates like everything else. It is still a waiting action meanwhile, with a time to send it, so a run sees it as one. A run that wants to change it is refused and tries again. The API keeps the time, so a closed tab doesn't stop a reply. When a new message came in meanwhile, it waits for the person again and the history says why.
- **What a person writes is an action too.** It gets the same delay, gates and history. The one gate it skips is that somebody has to be owed a reply. A draft that a person changed is left alone and never sends by itself.
- **Rejecting and undoing start a run**, because the rest of the loop can depend on it. The decision says nothing about the loop itself, so it is no evidence for the snapshot. In a run that nothing else started, whatever the Agent now believes, what is waiting, recorded or rejected stays as it is.

### What stays inside the team never asks (2026-12-28)

The first version asked about every action on its own. One answered question took three decisions: send the reply, add a label, mark it as answered. Only the first one was a decision.

- **Only what leaves the team can wait for a person**, which for a loop is a reply today. Creating issues has a setting too, and isn't built for loops yet. The title, labels, priority, blocker, resolution and who is owed run, or a gate drops them. Their autonomy settings are gone.
- **A teammate's word is enough to resolve a loop.** Asking somebody to confirm what they or a colleague just said is no safeguard. The customers who are owed the news still get it from a person.
- **The Agent never declines by itself.** Somebody on the team has to have said no.
- **What a person rejected or undid needs new cause.** The Agent used to suggest when it went against a person. Now it acts on good new evidence, and otherwise leaves it.

The cost is that nobody confirms a wrong resolution. It shows as done for seven days and can be undone, which counts as rejecting it, and a customer who comes back with something that needs an answer reopens the loop.

### One reply closes the loop (2026-12-28)

A reply that settles everything is also the end of the loop, so sending it shouldn't lead to a second step.

- **The Agent says whether the replies settle the loop** when it decides the next steps. Code can only refuse: a reply that leaves something open, a customer who is owed one and has none, or a message that nobody has read yet.
- **Closing is an action that depends on the replies.** It executes when the last of them is sent, with that message as its witness. Undoing the send stops both. When a customer is left out, it keeps waiting for their reply. Rejecting a reply or editing one withdraws it, because nobody has judged the new text (a run that plans the close while somebody edits is refused); the next run then reads what was sent and closes the loop if it is a full answer.
- **There is no plan object.** What waits on a loop is its replies and what depends on them. A stored plan would be a second place that says what is going to happen, and could disagree with the actions.

### Instant actions and jobs (direction, not built)

Every action so far is instant: accepting it approves the result. Deep investigations and fixes by a coding agent take minutes or hours, so nobody can approve their result up front. Those are **jobs**. The action starts one, and accepting it approves the attempt. The job runs outside the loop's run, and the loop goes on meanwhile. Its result comes back as an event, which starts a run that proposes what to do with it. Letting the Agent try a fix therefore never lets it ship one. This needs an action that can be in progress, fail or be cancelled, and results as a trigger.

## Considered options

- **A separate decision for each kind of next step** (one for replies, one for nudges, one for investigations): each is simpler, but they can't see each other, and the Agent would answer, nudge and investigate for a question that one reply settles.
- **One current position per run (the thread read), replaced on each re-read**: with many concerns per loop, one customer's message discards work for the others.
- **Rules that derive blocker and resolution from issue and PR state**: an open issue with an accepted workaround blocks no one, and a merged PR may not fix this customer's case.
- **Applying some changes directly while understanding the loop**: this lets resolution, which makes concerns owed, bypass the autonomy check.
- **Hard pins on human edits**: they leave stale titles and priorities behind. With no pins at all, the Agent and a teammate fight over the same field.
- **Showing gate-failed actions to a human for override**: a proposal nobody should accept is noise.
- **Holding placement for a human** (the concern goes to a loop of its own with a proposed merge, a tentative attachment, or no loop until placed): each one either creates throwaway loops, adds a second kind of membership, or needs a path through the product that bypasses loops. Placement is cheap to undo with a move, and the costly error, telling a customer about someone else's problem, is caught at the messages, which still follow autonomy.

## Consequences

- The thread read, its wholesale replacement and its partial-execution republishing retire. The feed shows proposed actions, and "needs you" becomes computable: an action waits for a human, or the blocker is us and there is nothing to propose.
- Run records exist per thread (thread pipeline) and per loop (loop pipeline).
- Autonomy reduces to one question per action at one point (block 4). It gets its own design session.
- Outbound messages trigger runs again, as bookkeeping. This partly supersedes [ADR 0017](./0017-inbound-only-trigger-causality.md): the thread run marks the concerns a reply addressed as current, and the loop run reconciles the actions it affects. What the team said can change what the Agent believes about the loop, so it can lead to new actions.
- In the glossary, Thread read, Synthesis, Autonomy stage, Inline suggestion and Entity finished retire. Run, Run record, Trigger, Read hint and Action gate are rewritten for both pipelines, and Action is a new entry. Grounding becomes an input to autonomy, not a gate: it decides whether a reply may go out on its own, not whether it is safe at all. A witness is a gate: a loop is never resolved without one.
