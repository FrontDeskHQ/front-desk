# Context

Glossary of domain terms. Implementation lives in code; decisions live in `docs/adr/`.

FrontDesk is being rebuilt around the [loop](#loop) ([ADR 0026](docs/adr/0026-loop-is-the-unit-of-work.md)). Entries marked **Pre-rebuild** have not been reviewed against that model yet; unmarked entries have.

## Terms

### Loop

One thing the team has to resolve for customers — a question, a bug, a request — together with every [concern](#concern) waiting on it. A loop gathers the [threads](#thread) where it came up and the [external issues](#external-issue) and [external pull requests](#external-pull-request) that resolve it. Issues and pull requests **link to the loop**, not to its threads, and linking is done from the loop, never from a thread. It is how a support person thinks about the work: "the CSV export bug", not "Priya's thread".

A loop **closes** only when the thing is resolved _and_ every thread waiting on it has been told. Resolution (a fix merging, a request declined, a question answered) is a milestone inside the loop, not its end. This is the forward-looking test: _will anyone in this loop need another update?_ If yes, it is open.

Every inbound ask lands in a loop. Most loops are small: one thread, opened and closed the same day, often without a human stepping in. Some span many customers and stay open for months while they wait on engineering (a feature request). Size and human involvement are properties of a loop, not different kinds of thing.

Threads and loops are many-to-many: a thread is in a loop because one of its [concerns](#concern) is attached there, so one thread can carry two concerns and sit in two loops, though most sit in one. Loops and external issues are many-to-many as well, usually one-to-one. A loop is **not** the external issue: loops exist without issues (questions, account requests), issues exist without loops (internal work), and the issue says "the work is done" while the loop says "and the customers know". A customer asking about something whose loop already closed starts a new loop; the Agent may answer it from the closed one.

The loop is the **unit of work**: ownership, priority, snoozing and the Agent's work attach to the loop, not to its threads. **Snoozing** only hides a loop from the feed: the loop keeps running and its timers keep counting, and it comes back when the snooze time comes, when the chosen event happens, or when a customer writes. Marking a loop **not needed** turns down everything that waits on it, takes its customers as up to date and hides it until somebody writes something new about it. It does not resolve the loop: nobody has said how it ended. Each loop has one **owner**, who moves it to resolution. Who is **responsible** for telling each owed thread is a separate question, answered by a single workspace-wide responsibility rule rather than stored per thread, so the rule can change without changing anything else. Today the rule is: the loop owner is responsible for every thread in the loop. A message to a thread goes out under the name of the person responsible for it, because the Agent has no identity of its own; that too is a swappable rule, not a fixed fact. Only customers wait on loops.

The owner of a new loop is picked by routing. Until routing exists, that is the workspace's first member. A thread joining a loop does not change its owner; when two loops merge, the older loop's owner survives; a loop split off another starts with the same owner. When the loop is held up by a teammate ("waiting on Marco to look at it"), that is the loop's current blocker, which the Agent chases, not a second loop. Internal work no customer is waiting on is not a loop.

A thread is in a loop as soon as a customer raises something on it. A thread where nobody has ("hi, anyone there?", "thanks!") has no concerns, is in no loop, and counts as closed. The Agent is always allowed to place a new concern in a loop: placement is never held for a human, whatever the autonomy settings, so no concern waits outside a loop. When the Agent is unsure a concern fits an open loop, it opens a new loop of its own. Merging, splitting or moving concerns between existing loops are Agent actions governed by autonomy like any other. A wrong merge is the costly error, because a customer would be told about someone else's problem.

Labels ("bug", "feature request", "billing") and priority belong to the loop, since they describe the thing; threads carry neither.

A loop has a **title** naming the thing ("CSV export times out on >10k rows"). The Agent writes it and keeps it current as the loop's understanding changes. A human edit is an intervention, not a pin: the Agent builds on the human's wording and may propose a new title when there is good new evidence (see Human interventions under the loop pipeline).

**State.** A loop's state lives in two layers, and everything else is derived:

- Each [concern](#concern) attached to the loop is **owed** (due something from us: a reply to what was raised, or an update because the loop changed in a way that matters to it) or **current** (the people in its thread know where things stand). The concern, not the person or company, is the unit: one message in a thread pays everyone in it, the same person raising it in two threads makes both concerns owed, and one thread can be owed on one loop and current on another. The Agent writes each thread's update knowing what the loop's other threads were already told ("I replied on Slack too, but since you emailed…"). A human can mark a concern current without a message. A **partial answer** is the exception: when the Agent sends a reply that leaves part of a concern unanswered, and says so, the concern stays owed until the team settles that part or the customer says they are fine without it.
- The loop has a **resolution**: unresolved, or resolved as _answered_, _delivered_, _declined_, _withdrawn_ (every concern in it was withdrawn) or _went quiet_ (we were waiting on the customer and they never came back; nothing is owed). While the loop is open it has a **blocker**, whoever has to move next: _us_ (the team has to reply, investigate or tell an owed thread), _engineering_ (the work is in engineering's hands), or _the customer_ (we asked them for something).
- A loop is **open** while it is unresolved or anyone is owed, and **closed** when it is resolved and everyone is current. While a thread is deleted its concerns are ignored, as if they were not in the loop, so a loop whose threads are all deleted is closed; restoring the thread brings them back. When the resolution changes, every concern whose customer has not been told that outcome becomes owed, except withdrawn ones: a shipped fix makes everyone waiting for it owed, while a customer whose question was just answered already knows.

A loop **needs you** when you are its owner and either it has a reply waiting for a human, or a customer is owed one or its blocker is _us_ and the Agent has no action to propose (the team has to move and the Agent does not know how).

"Owed" is the one condition the Agent and the [feed](#feed) react to. What used to be three kinds of loop are reasons someone is owed: _customer waiting_ (they asked and nobody replied), _escalation_ (owed while blocked on engineering past a time limit), _fix shipped_ (owed because the resolution changed and they have not been told). A loop can be open for months and need nobody, for example a feature request whose customers were all told "we'll let you know".

**History.** A loop keeps one history across all its threads, linked issues and pull requests, and the Agent's moves (joins, merges, resolutions, changes made from an Agent conversation, even when a thread was the thing tagged). Everything is recorded, except an action that a gate drops before anyone saw it, which only its run keeps; only entries that move the story are shown to humans, written as substance ("Priya reported that SSO stopped working"), not as events. The rest stays recorded for the Agent's context and in case what is shown changes. Raw messages live in the thread, not in the history. An entry has a type and that type's own data, and is never changed. The feed decides what to show: neighbors that say the same thing for several people read as one line there, but stay separate entries. One click is one entry, together with what followed from it. Stored in `loopHistoryEntry`.

**Undo** restores structure, never unsends. Undoing a merge brings both loops back as they were (owner, title, threads, each concern's owed or current state); messages already sent stay sent. Undoing a resolution puts back the one before it, which is usually unresolved, and concerns already current stay current: nothing is owed until the loop changes again or a customer writes back. A person can undo the last thing a person did on a loop, until something else happens on it: undoing something older would silently take back what was built on it. What the Agent did by itself to the title, a label or the priority can be undone until that same thing changes again, and a resolution until somebody writes, or it is resolved or reopened again. That counts as rejecting it: the Agent needs new cause to do it again, also with another value, such as _delivered_ after somebody undid _answered_. A loop that is unresolved again that way is blocked on whoever it was before, or else on _us_.

The Agent works in two pipelines: a **thread pipeline**, which works out the [concerns](#concern) on each thread as messages arrive and attaches them to loops, and does nothing else, and a **loop pipeline**, which works each loop as a whole with all its threads in view. Attaching a concern is one thing that wakes the loop pipeline, not the only one. Labels, related documentation, pull requests and issues are the loop pipeline's work.

**Loop pipeline** ([ADR 0027](docs/adr/0027-two-pipelines-one-action-funnel.md)). A loop run is four blocks of work:

1. **Trigger.** Loop events start a run: a concern attached, a follow-up on a concern, an outbound message about a concern the customer is then current on, linked work changed, a timer, a human change, and **candidate events**. Linked work changing means a fixed set of changes to a linked issue or pull request: its state, its assignee, a new comment, or a pull request linked to the issue; other edits wake nothing. A candidate event is something that may or may not belong to the loop, such as an issue or pull request an engineer opened, which the run relates or dismisses. Candidates come from a **matcher** outside the loop pipeline that, like concern placement, searches open loops and sends a candidate event to each plausible one; each loop decides for itself. A loop has one run at a time. While a run is queued, new events join it, so a run has a list of triggering events; once it has started, new events queue the next run.
2. **Snapshot.** The run builds its **snapshot**, its current belief about the loop, from the concerns' gists, the conversations they come from, linked work, [read hints](#read-hint) and history: the title, labels and priority, the resolution, the blocker, and which concerns are owed. The blocker and the resolution are the Agent's judgment, with linked issue and pull request state, who was asked, and what was already said as evidence. An external outcome is evidence, not a verdict: a merged pull request may not fix this customer's case, and an open issue with an accepted workaround may not block anyone. Besides the two automatic sources (a new concern or follow-up, and a resolution change), the Agent may judge a concern owed when the loop's understanding changes in a way that matters to it (a workaround is found). It only ever adds to who is owed: a message to the customer, or a human, makes a concern current, never the snapshot. The snapshot changes nothing on the loop and is internal to the run: people always see the loop's real state, and the snapshot is recorded only for debugging.
3. **Propose.** Everything that would change the loop or reach anyone becomes a proposed **action**: drafting a message to a customer or a teammate, a nudge, setting the resolution, the blocker, labels, priority or the title, marking concerns owed, linking or dismissing an issue or pull request, merging, splitting. There are no exceptions, the blocker included. Each action has its own life: a later run updates or withdraws only the actions its new evidence affects or that are plainly wrong; nothing is replaced wholesale. The snapshot judges the loop fresh and never sees the actions, so it can differ from one for no reason. When it goes against what is already on the loop, the Agent first decides whether there is cause: something new about that very point, or a record that is plainly wrong. Without cause the title, labels, priority, blocker and resolution stay. What a human rejected or undid only comes back when there is something new about that very point since, in a conversation or in linked work. An action can **depend on** another: it waits until that one executes and is withdrawn if it is rejected (an "it's fixed" draft depends on setting the resolution to delivered, and so does marking a concern owed that news).

   Propose answers two questions, from the same snapshot. _Are the records right?_ compares what the loop says with the snapshot, as above. _What should happen next?_ picks the **next steps**: what moves the loop towards being resolved. It finds out what can be done, decides once with every option in view, and prepares what it chose, such as a draft. One decision covers all kinds of steps, so they fit together: when the docs answer the question, there is nothing to investigate. Answering from the docs is the only kind of step so far.
4. **Execute.** Each action first goes through the action gates, deterministic checks that it is safe at all (no resolution without something that shows it). An action that fails a gate is dropped and recorded in the run; it is never proposed to a human, because a proposal nobody should accept is noise. What stays inside the team then runs: the title, labels, priority, blocker, resolution and who is owed never wait for a human. A reply follows the autonomy settings: if the Agent may send it on its own, it does; otherwise it waits for a human. This covers everything waiting on the loop, also what earlier runs left. A reply also waits, even when a human accepts it, while the thread has a message the Agent has not read. A human accepting an action goes through the gates too. The loop's state changes only through executed actions, or through a human acting directly: a human never goes through the funnel to act (replying from the thread view, setting a label by hand, or asking the Agent in a conversation for something specific; whatever the Agent adds beyond the request is a proposed action). A direct action applies at once, is recorded as an intervention, and wakes the loop as a human change, whose run reconciles the proposed actions it affects. Assigning, snoozing and marking a loop not needed wake nothing: they leave the Agent nothing to judge. A merge is one action shared by both loops: whichever run proposes it first creates it, the other loop's run sees it and does not propose it again, and either loop's owner can act on it. A merge or split ends the run once it executes: the remaining actions are dropped and the affected loops get fresh runs. The run is recorded here, covering all four blocks: the triggering events, the snapshot, the proposed actions and what happened to each. A rejected action is recorded in the loop's history as evidence, so later runs do not propose it again unless new evidence appears.

- **Human interventions** (editing a draft, setting a property, rejecting an action, doing something by hand) are recorded in the loop's history, and the Agent respects them by judgment, not by hard pins. A run builds on an intervention instead of replacing it: a draft a human edited but did not send keeps their changes, plus only what new evidence calls for (an updated status of the loop). The Agent updates the draft itself; there is no separate revised version to accept, and sending stays the human's choice. (Today the Agent leaves such a draft exactly as it is, and only withdraws it once a teammate has answered.) The Agent may change what a human set when there is good new evidence against it, but having a human's choice against it lowers its confidence, so it needs a stronger cause: nobody is asked before it changes the loop. A rejected action is one such intervention.
- A **nudge** to engineering goes on the linked issue, where the work and its context live; with no linked issue it goes to the loop owner in FrontDesk.
- The thread pipeline has the same four blocks: it is triggered by messages, its snapshot is the concerns on the thread and where they fit, it proposes attaching concerns to loops or opening new ones, and placement always executes: the Agent never needs permission to place a new concern.
- Each pipeline keeps its own run records: thread pipeline runs per thread (concerns found, placements), loop pipeline runs per loop.
- **Timers** are fixed product rules, not Agent-chosen: an owed concern left unanswered too long, a blocker gone quiet too long. The limits come from the product values (flag silence at 24 hours, chase an escalation at 4 working hours). Silence counts from the customer's message, not from when a reply was drafted: a draft waiting for a human does not pause the clock.

**Reopening.** A closed loop reopens when a customer in one of its threads says the thing is not resolved for them, and then only that concern is owed, or when the team says in one of them that it is not resolved after all, such as a fix that was rolled back. The Agent does both by itself. Gratitude does not reopen a loop. A linked external issue reopening does not either: engineering state never creates a customer debt on its own. The same problem reported later by a customer who was not in the loop starts a new loop, linked to the old one as a possible regression.

_Avoid_: "ticket", "case", "conversation" (that is a [thread](#thread)); "escalation loop" (an escalation is a loop's blocker, not a loop); treating a loop as closed when its fix ships; "duplicate threads" (threads about the same thing share a loop).

### Concern

One thing a customer has raised in a [thread](#thread): a question, a bug report, a request. Concerns belong to the thread. Each new message triggers the thread pipeline to re-read the thread and work out which concerns exist on it: a message may raise a new concern, add to an existing one, or touch none ("thanks!"). Each concern is attached to one [loop](#loop): an open loop it fits, or a new one. A new concern never reopens a closed loop it matches; its new loop is linked to the closed one as a possible regression. A follow-up on a concern already in a closed loop can reopen it (see Reopening). Each concern keeps a **gist**: what was raised and what the customer has added since. A loop's understanding is built from its concerns' gists. To find a loop for a new concern, the thread pipeline searches the gists of every loop's concerns, so a loop is found through any customer's wording of the problem. Finding that a thread is "the same thing" as another is placement: there are no duplicate threads, only concerns in the same loop.

A concern is **account-specific** when settling it does nothing for anyone else, because the work is on that customer's own account or data ("refund this invoice", "delete our workspace"). It never shares a loop: it looks for none, and none is offered its loop. The Agent judges this again on every run. A concern that only turns out to be account-specific after it joined a shared loop stays there until it is split off, but nothing new is matched against it.

A concern can be **withdrawn** when its customer no longer needs it ("never mind, we moved off CSV"): it stays in the loop's history, is never owed again, and does not keep the loop open.

Outbound messages are read too, as bookkeeping: a teammate's reply, even one typed directly in Slack, marks the concerns it addressed as current. One about a concern its customer is then current on also wakes the loop, because it can change what the Agent believes (the fix is live); one about nothing the customer raised wakes nothing. Merging loops re-attaches one loop's concerns to the other, splitting moves some concerns to a new loop, and undoing either restores the attachments. _Avoid_: "ask" (the feed's question to the user), "request" (collides with feature request), "issue" (an [external issue](#external-issue)).

### Action

Anything a [run](#run) proposes that would change state or reach anyone: a draft to a customer or a teammate, a nudge, setting a loop's resolution, blocker, labels, priority or title, marking concerns owed, linking or dismissing an issue or pull request, placing a concern, merging, splitting. There are no exceptions; a loop's real state changes only through executed actions or a human acting directly ([ADR 0027](docs/adr/0027-two-pipelines-one-action-funnel.md)). Each action has its own life: a later run updates or withdraws only the actions its new evidence affects or that are plainly wrong. An action can **depend on** others: it waits until all of them have executed, and is withdrawn when one of them is rejected, withdrawn, dropped by a gate, or changed by a person. That is how replies that settle everything customers asked close the loop: _answered_ depends on them, runs with the last one, and never waits for a human by itself. In the execute block an action first goes through the [action gates](#action-gate), then autonomy: the Agent executes it, or it waits for a human. A merge is one action shared by both loops. An action is **instant**: a human who accepts it approves the result itself, such as the text of a reply. Work that takes longer, such as a deep investigation or a fix by a coding agent, will be a **job**: the action only starts it, so a human approves the attempt, and its result starts a new run that proposes what to do with it. Jobs are not built yet. _Avoid_: "suggestion", "read" for a single proposed action.

### Support Intelligence

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

Product name for the Agent's proposals to humans — the proposed [actions](#action) and the settings that govern them. Not an object. _Avoid_: using it as a synonym for an [action](#action), the [feed](#feed), or the conversational agent chat.

### Thread read

Retired. The Agent's output is separate [actions](#action) proposed by each run, not one current position per thread replaced on every re-read ([ADR 0027](docs/adr/0027-two-pipelines-one-action-funnel.md)). _Avoid_: "thread read", "agent read".

### Inline suggestion

Retired. A suggested label is an [action](#action) on the loop like any other: proposed by a loop run and executed or left for a human by the same funnel. There is no separate surface or fast path for labels. _Avoid_: "inline suggestion", "inline track".

### Feed

The main surface: the [loops](#loop) the current person owns, grouped by where each stands for them: _needs you_, _Agent's on it_ (including open loops with nothing in motion), _snoozed_ and _done_ (closed, marked not needed or handed to somebody else in the last seven days, with who did it, the Agent included). Where a loop stands is computed from the loop, never stored. Each item is one loop and asks one question at a time, always about a message: send the waiting replies, or write one when the Agent has nothing to propose. When those replies settle the loop, the same question says so ("Send Priya the steps and close this?"). It never asks about what the Agent keeps track of, such as labels or whether the loop is resolved. The Agent writes the words of an item, its **card**, for that one question; when they are about an earlier question, the item shows plain facts instead. Everything a person does on an item can be undone until something else happens on the loop, except editing a draft, and a sent message, which can only be stopped in its first five seconds. _Handled by the Agent_, receipts of what the Agent did on its own since you last looked, is not built yet. Shows "you're all caught up" when empty. _Avoid_: "signal" for a feed item (retired with the per-thread Signals page); "pattern signal" (a trending issue is a loop many customers wait on).

### Entry processor

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A [processor](#processor) that prepares raw thread data for everything downstream — summarisation, embedding, message extraction. Its output is _processor-facing_, never user-facing. Its output feeds the thread pipeline's concern gists and the loop pipeline's [read hints](#read-hint).

### Thread digest

Retired. One summary per thread mixed the stories of different loops; each [concern](#concern) keeps its own gist instead. _Avoid_: "thread digest" for a concern's gist.

### Read hint

Evidence about a [loop](#loop) gathered for a loop run's snapshot: related documentation, related pull requests, related issues. A hint is _evidence, not an action_: the run decides whether it leads to one (a proposed link, a cited doc). Hints provide **breadth** (always-on detectors that surface leads); the Agent's tools provide **depth** (investigating a lead on demand). Hints belong to the loop pipeline. The duplicate hint is retired: finding that a thread is about the same thing as another is [concern](#concern) placement.

### Hint processor

A [processor](#processor) that produces zero or one [read hint](#read-hint) for a loop: _related-docs_, _related-PRs_, _related-issues_. It only gathers and scores evidence; it never proposes an action. Each owns its own input dependencies and skips when its prior hint is still valid.

### Run

One execution of a pipeline over one [thread](#thread) (thread pipeline) or one [loop](#loop) (loop pipeline), in four blocks: trigger, snapshot, propose, execute ([ADR 0027](docs/adr/0027-two-pipelines-one-action-funnel.md)). A run has a list of [triggers](#trigger) rather than one cause: triggers join a run while it is queued, and once it has started they queue the next run. A loop has one run at a time. _Avoid_: "batch": a run covers exactly one thread or one loop.

### Run record

A durable record of one [run](#run), kept per thread for thread pipeline runs and per loop for loop pipeline runs, so the team can understand afterwards how the Agent reached a judgment or took an action. It covers all four blocks: the triggers, the snapshot, the proposed [actions](#action) and what happened to each (dropped by a gate, executed, waiting for a human, rejected, withdrawn). The snapshot is recorded for debugging only; people see the loop's real state. A run record is not the loop's history shown to people. _Avoid_: treating the run record as the current Agent surface or as a single log line.

### Run attempt

One actual worker execution of a [run](#run), including a retry after a queue failure. A run record keeps one attempt for each execution so a later investigation can distinguish the first failure from the retry that completed, rather than overwriting the earlier evidence. _Avoid_: calling a retry a new logical run when the queue job is the same cause.

### Run event

An ordered observation within a [run record](#run-record): a block of the run, a model interaction, tool use, gate result, autonomy decision or action outcome. Run events describe what happened and what the Agent was allowed to see at that point, so a sequence can be reconstructed instead of inferred from the final actions. _Avoid_: using "event" for what starts a run; that is a [trigger](#trigger).

### Agent-visible context

What was actually supplied to the Agent during a [run](#run): the thread's messages or the loop's state, concerns' gists, linked work and history, [read hints](#read-hint), [triggers](#trigger) and tool results. It is the evidence boundary for a [run record](#run-record): server-only configuration, credentials, and unrelated storage are outside it. _Avoid_: treating everything the worker can access as Agent-visible.

### Processor

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A unit of work in the pipeline with declared dependencies, run in dependency order. "Entry" and "hint" are _conceptual categories_ of processor, not different code shapes; they share one definition. How processors map onto a run's four blocks is not designed yet.

### Trigger

One event that starts a [run](#run), carried into the run as its reason for running, with any payload. Thread pipeline triggers are messages, inbound and outbound. Loop pipeline triggers are: a concern attached, a follow-up on a concern, an outbound message about a concern the customer is then current on, linked work changed, a timer, a human change, and a candidate event.

- **Linked work changed** is a fixed set of changes to a linked [external issue](#external-issue) or [pull request](#external-pull-request): its state, its assignee, a new comment, or a pull request linked to the issue. Other edits trigger nothing. A closed issue or merged pull request is evidence for the run's judgment of the resolution, not a verdict.
- A **candidate event** is something that may or may not belong to the loop, such as an issue or pull request an engineer opened. It comes from a **matcher** outside the loop pipeline that searches open loops and sends a candidate to each plausible one. It is not a link: the run relates it or dismisses it. An **explicit reference** (a FrontDesk loop URL or ID in the issue or pull request) skips the matcher and links directly.
- A **human change** is a person rejecting an action, or undoing something on the loop. It is not evidence: a run that only a human change started changes nothing else, and never proposes again what was rejected.
- A **timer** is a fixed product rule (an owed concern left unanswered, a blocker gone quiet), never chosen by the Agent.
- An **outbound message** is bookkeeping: the thread run marks the concerns it addressed current, and the loop run reconciles the actions it affects (a draft that is now redundant) and can propose new ones when the message changes where the loop stands (the fix is live) ([ADR 0027](docs/adr/0027-two-pipelines-one-action-funnel.md), amending [ADR 0017](docs/adr/0017-inbound-only-trigger-causality.md)).

_Avoid_: the old trigger kinds `pr_matched`, `entity_finished`, `sla`, `supersede`.

### Entity finished

Retired. A linked issue closing or pull request merging is a _linked work changed_ [trigger](#trigger); the loop run reads its [external outcome](#external-outcome) as evidence for the resolution, not as a verdict. _Avoid_: "entity finished", `entity_finished`.

### Synthesis

Retired. Its job is split between a [run](#run)'s snapshot block (the current belief about the loop) and its propose block (the [actions](#action)). _Avoid_: "synthesis".

### Autonomy

How far the Agent may go with what leaves the team. There is one setting, _off_, _suggest_ or _auto_, for each kind of [action](#action) that does: replies to customers, and creating issues (not built yet for loops). Both default to _suggest_. It is applied in a run's execute block after the [action gates](#action-gate). On _auto_ a reply is sent only if its [grounding](#grounding) supports it and nobody rejected a reply to the same concern before; otherwise it waits for a human like a _suggest_ one. With _off_ none is proposed, and the Agent's own waiting ones are withdrawn at the loop's next run. A draft that a person wrote or edited stays.

What stays inside the team has no setting and never waits: the title, labels, priority, blocker, resolution, who is owed, and where a new concern goes. It runs, or a gate drops it. Asking about it would cost a person a decision for something they can take back.

### Autonomy stage

Retired. Autonomy applies in a [run](#run)'s execute block, to each [action](#action) after the [action gates](#action-gate): the Agent executes it, or it waits for a human. Only what leaves the team can wait. _Avoid_: "autonomy stage", "autonomy helper".

### Action availability

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

Whether an action is _able_ to execute at all on this run, given the [organization](#organization)'s [integrations](#integration) and configuration **and** the state of the [thread](#thread) itself — as opposed to whether the org has _permitted_ the Agent to, which is autonomy's job. Availability is resolved before the run proposes [actions](#action) and shapes what it may propose, so the Agent never proposes a move that cannot execute. Most actions self-gate on evidence (no mirrored pull requests, no PR to link); actions that need no evidence, such as issue creation, need an explicit availability rule. Issue creation carries both halves: the org needs a usable default issue target, and the thread must not already link an issue — a thread links a single issue, so a second file can only be refused at execution. Linking an issue stays available on an already-linked thread, since re-linking to a different issue is legal. _Avoid_: describing an unavailable action as "off" — `off` is a deliberate org choice; and treating availability as purely org-scoped.

### Action gate

A deterministic check in a [run](#run)'s execute block that an [action](#action) is safe to execute at all, whoever would execute it (no resolution without something that shows it). Gates run before autonomy. An action that fails a gate is dropped and recorded in the [run record](#run-record), and is never proposed to a human: a proposal nobody should accept is noise. Distinct from autonomy (may the Agent do it on its own) and from [action availability](#action-availability) (can it run at all here).

Reply [grounding](#grounding) is not a gate: it is an input to [autonomy](#autonomy). The [witness](#witness) of a resolution is one.

### Grounding

What backs a [reply](#action). It is an input to [autonomy](#autonomy), not an [action gate](#action-gate): a reply without enough of it still goes to a human, but never sends by itself. Today only a reply backed by the docs can.

A reply is backed by the docs when the pages answer the customer's need _as asked_. A page that is merely related, or that answers an adjacent question, does not. The Agent lists what the customer needs, and an answer to a need counts only with word-for-word quotes that really are on a page. The reply is written from those answers alone, without the pages, so it cannot fill in the rest. What the docs don't answer is named in the reply and kept on the action. When they answer nothing, there is no reply, and the [run record](#run-record) says why.

A **state report** ("we're aware, tracked in #412") asserts nothing about the product, only what the Agent can already see. No reply does that yet.

A reply also needs a **sender**. The Agent has no identity of its own, so a reply goes out as whoever sent it. One the Agent sends by itself goes out as the loop's owner, and waits for a human when the loop has none.

The pages behind a reply are shown to humans, and linked in the reply itself. _Avoid_: "confidence" for this concept, "reply score".

### Witness

What shows that a [loop](#loop) is resolved: the one message, or the one linked issue or pull request, that the Agent points to when it proposes a resolution. Code then checks that it is still there, on one of the loop's threads, and for linked work that it has not been reopened since. One of three kinds:

- **`customer_confirmed`**: a customer said that the thing is settled for them. Thanking is not confirming.
- **`entity_settled`**: a linked [external pull request](#external-pull-request) merged, or a linked [external issue](#external-issue) closed with a `delivered` [outcome](#external-outcome). A duplicate counts by the outcome of the issue that replaces it.
- **`team_stated`**: a teammate said so in one of the conversations.

The [action gate](#action-gate) drops an _answered_, _delivered_ or _declined_ without a witness, and after the loop was reopened, one with a witness from before that. Any kind will do for the first two: a teammate's word is trusted. A _declined_ needs a teammate's: the Agent never says no by itself. When only linked work was declined, the loop stays unresolved and blocked on _us_, so somebody tells the customer. Reopening a loop, and _withdrawn_ when every concern in it was withdrawn, need no witness.

Not [grounding](#grounding), which is about what a _reply says_; a witness is about a _state change_. Both are named kinds because a self-reported score can't be checked. _Avoid_: "confidence", "proof", "status score".

### Autonomous action

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A receipt of work the Agent performed without human approval. Carries an undo affordance when the action is reversible by construction.

### Connector

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The reusable provider code (Discord, Slack, GitHub, Linear) that adapts one external system to FrontDesk. A connector statically **declares** the set of [capabilities](#capability) it provides, and the FrontDesk core routes capability calls generically. A named provider may appear in core only where a documented product policy deliberately differs, such as Linear retaining engineering-state authority. Distinct from an [integration](#integration), which is _one org's installed instance_ of a connector. _Avoid_: "provider" or "adapter" as the noun for this (reserve "provider" for the external system's name string, e.g. `provider: "github"`).

### Capability

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A role a [connector](#connector) can play, expressed as a typed interface (a bundle of methods) the connector opts into implementing. Kinds: support entry point, issue tracker, PR tracker, team notification center. A connector may implement any number of them (GitHub = issue tracker + PR tracker; Linear = issue tracker; Slack = support entry point + notification center; Discord = support entry point only). The core asks "does this org have an integration whose connector provides capability X?" rather than naming a provider.

### Integration

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

One org's installed, configured instance of a [connector](#connector). A row in the `integration` table (`type`, `enabled`, `configStr`), scoped by `organizationId`. "Integration" is the _installed connection_, not the code that powers it (that is the [connector](#connector)) and not the role it plays (that is a [capability](#capability)). Distinct from the [external install](#external-install): `enabled` here is FrontDesk's local switch, not whether the install still exists on the other system.

### Integration credential

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

An [organization](#organization)-scoped secret that authorizes one [integration](#integration) to act in its external system, such as a rotating OAuth access/refresh-token pair. It is private authorization material, not organization-visible integration configuration. Distinct from an [internal API key](#internal-api-key), which authenticates FrontDesk-owned services rather than an organization's external install. _Avoid_: "integration config" when the secret specifically is meant.

### Authorization

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The handshake by which an organization grants one [integration](#integration) access to its external system, producing an [integration credential](#integration-credential). A [connector](#connector) opts into authorization; FrontDesk core owns the handshake's bookkeeping and custody of the resulting credential, while the connector alone understands what the credential contains, how to refresh it, and how to revoke it. Revoking the authorization is what **disconnect** means, and is a property of the [integration](#integration) — not of any [capability](#capability). _Avoid_: "OAuth" as the name for the flow (OAuth is one mechanism); "connect" (reserved for installation-style setup).

### External install

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The counterpart of an [integration](#integration) on the external system — the GitHub App installation, Slack workspace install, Discord bot membership, etc. FrontDesk does not own it; the external system does. An integration may be `enabled: false` while its external install still exists, or `enabled: true` after the external install has been removed (stale). _Avoid_: calling this "the integration" or saying "integration enabled" when the external side is meant.

### External install liveness

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

Whether an [integration](#integration)'s [external install](#external-install) still exists and is reachable on the other system. Orthogonal to FrontDesk's `integration.enabled` flag and to any [capability](#capability) the connector provides — it is a property of the install itself, not of issue tracking, notifications, or support entry. The probe answers existence/reachability only (e.g. GitHub: installation still present); it does not validate repository access or broader install usability.

### Developer tooling

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

### Organization

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A FrontDesk tenant and membership boundary. It owns threads, integrations, and configuration; a user gets access through organization membership. _Avoid_: "account" when the tenant is meant.

### Internal API key

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A FrontDesk-owned credential that is trusted everywhere, used by internal services and tooling. It never belongs to an [organization](#organization), even when a request made with it acts on one. _Avoid_: "private API key" or "connector key".

### Private API key

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

An [organization](#organization)'s own secret for authenticating server-to-server requests. It stands for the organization rather than the person who created it, and carries none of an [internal API key](#internal-api-key)'s reach.

**Internal developer**: A workspace user with a verified `@tryfrontdesk.app` email address. An internal developer may use [developer tools](#developer-tool) for any [organization](#organization) they belong to; this does not make them an organization owner. _Avoid_: "admin" as a synonym — ownership and internal status are different concepts.

**Developer tool**: An internal-only surface for inspecting or intentionally exercising FrontDesk behavior. Developer tools are available to internal developers in the organizations where they are members, regardless of deployment environment.

**Developer action**: A named operation exposed by developer tools to exercise or repair a supported workflow for a selected organization or [integration](#integration). Developer actions are explicit commands owned by the developer-tool surface, not [capabilities](#capability): they are not part of the connector's product-role vocabulary and are not discovered dynamically.

**Example dialogue**:

> **Dev**: Can I run the GitHub backfill in production for Acme?
>
> **Domain expert**: Yes, if you are an internal developer and a member of Acme. The action operates through Acme's GitHub integration; it does not grant access to any other organization.

### Thread

The unit of customer conversation in FrontDesk: a single stream of messages in one channel. A thread carries no workflow state of its own: status, ownership and resolution belong to its [loops](#loop), and a thread is open while any of its loops is open. A thread originates from one place — its `externalId` / `externalOrigin` record _where it came from_ (for example, Discord or Slack). Stored in `thread`.

### Thread status

**Open** or **closed**, worked out from the thread's [loops](#loop) each time it is shown and never stored or set by hand: a thread is open while any of its [concerns](#concern) sits in an open loop, and closed otherwise, including when it has no concerns. The forward-looking test ("will anyone need another update?") applies to the loop. _Avoid_: "Done", "Resolved", "Duplicated" as thread states; "duplicate thread" (threads about the same thing share a loop).

### Message direction

Which side of a [thread](#thread) a message came from, derived from its author rather than stored on it. **Inbound** is the customer's side; **outbound** is the organization's. Direction decides what the thread pipeline does with a message: an inbound message may raise a [concern](#concern) or follow up on one; an outbound message never raises one, it marks the concerns it addressed current.

Outbound means the author is a **member of the thread's organization** — membership, not merely an authenticated account. Historical customer authors may still reference rows in the shared `user` table, so "has a user id" answers the wrong question. Membership remains the authoritative test.

An author FrontDesk cannot place — a connector-relayed identity, which arrives with an external id and no membership — is **unknown**, and unknown counts as inbound. The two errors are not symmetrical: counting unknown as outbound would silence a colleague of the customer adding real evidence to a thread, invisibly; counting it as inbound means a teammate answering in Discord is read as a customer's follow-up, which is visible and can be corrected. The consequence to hold on to is that a teammate's reply is recognized as bookkeeping only when FrontDesk can place its author.

Direction is coarser than the three author roles used to tag a transcript for the Agent — _customer_ (the thread's opener), _teammate_, _unknown_ — but it is not a bucketing of them: the roles answer _who is speaking_ and settle the opener as the customer before membership is consulted, so a teammate who opened a thread is tagged _customer_ and is outbound all the same. Direction asks about membership and nothing else. _Avoid_: "agent" for the teammate role — the Agent is the AI, and this concept exists precisely to keep the two apart; "internal/external" (that word is already overloaded, see [flagged ambiguities](#flagged-ambiguities)).

### External issue

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

An issue in an external developer system that FrontDesk **mirrors** read-only. The external system is authoritative; our copy is a downstream replica updated only from inbound webhooks/backfill, never written canonically from our side. It has a stable provider-scoped identity and a provider-local short reference (for example, GitHub `123` or Linear `ENG-456`). A [thread](#thread) may **link** to one external issue; the link is a reference, not ownership. _Avoid_: "GitHub issue" or "Linear issue" when the provider is immaterial, "ticket".

### External outcome

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The customer-impact result of a finished [external issue](#external-issue) or [external pull request](#external-pull-request), normalized as `delivered` (work completed or merged), `declined` (not planned or rejected), `superseded` (moved to an authoritative successor), or `unknown` (the provider supplied no usable reason). Providers keep their own state names behind this vocabulary. _Avoid_: carrying provider state reasons into Agent policy.

### External pull request

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A pull request in an external developer system that FrontDesk mirrors under the same read-mirror rules as an [external issue](#external-issue). Distinct from an external issue because it carries PR-only facets (merge state, draft, branches). A thread may link to one. _Avoid_: "PR" alone when ambiguous, "merge request".

### Mirror

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

FrontDesk's local, read-only replica of authoritative external data ([external issues](#external-issue) and [external pull requests](#external-pull-request)). The external system is the source of truth; the mirror is only ever updated _from_ it (webhooks + backfill + drift reconciliation), never written canonically from our side. Actions taken in FrontDesk go out to the external system and round-trip back into the mirror. Used as a verb ("we mirror the repo's issues") and a noun ("the mirror"). _Avoid_: "cache" (implies disposable/expiry; the mirror is durable and queried as primary), "sync copy".

### Index

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

A vector index over exactly one kind of entity — threads, messages, documentation chunks, [external pull requests](#external-pull-request), [external issues](#external-issue). Every index answers the same three questions the same way, so they are instantiations of one thing rather than five separate mechanisms:

- **Identity** — which fields name a point, so re-indexing an entity overwrites it in place instead of accumulating a second copy. Never random.
- **Eligibility** — which stored points similarity search may return. Deliberately per-index (see [PR index](#pr-index) against [issue index](#issue-index)); an index that filters nothing still has an eligibility rule, it is just "everything".
- **Freshness** — what keeps the index in step with its source, and which updates are cheap (a payload edit) against which force a re-embed (a content change).

An index is always scoped by [organization](#organization); no caller supplies that filter. An empty search result means _nothing matched_ — a backend failure raises instead, so a caller persisting a [read hint](#read-hint) never mistakes an outage for "no evidence" and clears a valid lead. _Avoid_: "collection" when the concept is meant (that is the storage-level name for one index's backing store).

### PR index

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The [index](#index) of mirrored [external pull requests](#external-pull-request), kept in step with the [mirror](#mirror) so PR↔thread similarity can be searched. Its eligibility rule is the strict one: each indexed PR carries an **`eligible`** flag — true only while the PR is _open and non-draft_ — and search filters to eligible PRs. Every mirror write (webhook, backfill, drift reconciliation) refreshes the index; close / convert-to-draft flips `eligible` false, reopen / ready_for_review / content edits refresh it. Indexing never starts a [run](#run). Nothing searches it yet; the related-PRs [hint](#read-hint) of the loop run will. A PR is embedded from its _title + body + head ref_.

### Issue index

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The [index](#index) of mirrored [external issues](#external-issue), the counterpart to the [PR index](#pr-index). Its **eligibility** rule is deliberately _not_ the PR one: every non-deleted issue is eligible regardless of open/closed state, because a closed issue is often the most useful thing a [thread](#thread) can link to ("this was fixed in #412") and the strongest reason _not_ to file a new one. State travels in the evidence so the Agent decides what it means, rather than the index deciding for it.

### Default issue target

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

The [organization](#organization)-designated sub-resource (e.g. a GitHub repository or Linear team) where **Agent-initiated** issue creation lands. Distinct from the primary [integration](#integration) for the issue-tracker [capability](#capability), which answers _which external system_; this answers _where inside it_. The Agent never chooses the target itself: when no default is set and the connector exposes available targets, FrontDesk falls back to the first one (the same "first when unset" rule as the primary integration). A tracker without target discovery requires an explicit default. Issue creation is unavailable to the Agent only when no usable target exists. Humans remain free to pick any target, including when accepting an Agent proposal.

### Flagged ambiguities

> **Pre-rebuild.** Not yet reviewed against the [loop](#loop) model; may describe the old thread-centric design.

**"External" is overloaded.** On a thread, `externalId` / `externalOrigin` mean _where the thread itself originated_ (Discord channel, Slack message). This is **not** the same as a linked [external issue](#external-issue) / [external pull request](#external-pull-request), which is a separate developer-system entity the thread points to. When the origin is meant, say "thread origin"; when the linked entity is meant, say "external issue / pull request".
