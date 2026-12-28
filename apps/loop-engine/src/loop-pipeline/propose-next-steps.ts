import { isConcernEvent, isLoopReply } from "@workspace/schemas/loops";
import type {
  LoopActionOutcome,
  LoopEvent,
  LoopNextSteps,
  LoopReply,
  LoopSnapshot,
} from "@workspace/schemas/loops";

import { decideNextSteps } from "./decide-next-steps";
import type { Option } from "./decide-next-steps";
import type { Loop } from "./describe-loop";
import { findAnswers } from "./find-answers";
import type { LinkedWork } from "./linked-work";
import type { DocsPage } from "./read-docs-pages";
import { writeReply } from "./write-reply";

type Concern = Loop["concerns"][number];
type ReplyAction = Omit<Loop["actions"][number], "change"> & {
  change: LoopReply;
};

/** Why a waiting draft makes no sense any more, whatever anyone believes. */
const obsoleteReason = (
  { change: { concernId }, isByPerson, isWrittenByPerson }: ReplyAction,
  loop: Loop
): string | null => {
  if (isWrittenByPerson) {
    return null;
  }
  if (loop.replyAutonomy === "off" && !isByPerson) {
    return "The team turned replies off.";
  }
  const concern = loop.concerns.find(({ id }) => id === concernId);
  // Its thread is deleted, and can be restored.
  return !concern || concern.state === "owed"
    ? null
    : "The customer is not waiting for a reply any more.";
};

/**
 * Whether to look at a concern now. A draft that waits, was sent or was rejected
 * is only looked at again when its customer wrote something since, and one that a
 * person works on never is.
 */
const isUpForDecision = (
  { id, state }: Concern,
  {
    events,
    loop,
    replies,
  }: { events: LoopEvent[]; loop: Loop; replies: ReplyAction[] }
): boolean =>
  state === "owed" &&
  loop.replyAutonomy !== "off" &&
  !replies.some(
    ({ change, isByPerson, status }) =>
      change.concernId === id && isByPerson && status === "waiting"
  ) &&
  (replies.every(({ change }) => change.concernId !== id) ||
    events
      .filter(isConcernEvent)
      .some(({ concernId, kind }) => concernId === id && kind === "follow_up"));

/**
 * The replies that settle the loop together, or null. Code only ever says no
 * here: every customer who waits has to get one, and none of them may leave
 * something open or say what a person made of it.
 */
const settlingReplies = (
  actions: LoopActionOutcome[],
  {
    loop,
    replies,
    snapshot: { owed, resolution },
  }: { loop: Loop; replies: ReplyAction[]; snapshot: LoopSnapshot }
): string[] | null => {
  if (
    resolution.value !== "unresolved" ||
    resolution.blocker.value === "engineering"
  ) {
    return null;
  }
  const drafts = new Map(
    replies
      .filter(({ status }) => status === "waiting")
      .map(({ change, id, isByPerson }) => [id, { change, isByPerson }])
  );
  for (const { actionId, change, outcome } of actions) {
    if (outcome === "withdrawn") {
      drafts.delete(actionId);
    } else if (isLoopReply(change)) {
      drafts.set(actionId, {
        change,
        isByPerson: drafts.get(actionId)?.isByPerson ?? false,
      });
    }
  }
  const waitingFor = new Set([
    ...loop.concerns
      .filter(({ state }) => state === "owed")
      .map(({ id }) => id),
    ...owed.map(({ concernId }) => concernId),
  ]);
  const answering = [...waitingFor].map((concernId) =>
    [...drafts].find(([, { change }]) => change.concernId === concernId)
  );
  const isAnswered = answering.every(
    (draft) => draft && !draft[1].change.missing && !draft[1].isByPerson
  );
  return answering.length > 0 && isAnswered
    ? answering.flatMap((draft) => (draft ? [draft[0]] : [])).toSorted()
    : null;
};

/**
 * What happens to the plan to close the loop once its replies are sent.
 * `closing` is what this run decided, or null when it had nothing to decide.
 */
const planClosing = (
  dependsOnActionIds: string[] | null,
  {
    closing,
    loop,
    runId,
  }: { closing: LoopNextSteps["closing"]; loop: Loop; runId: string }
): LoopActionOutcome[] => {
  const current = loop.actions.find(
    ({ change, status }) =>
      status === "waiting" && change.kind === "set_resolution"
  );
  const isPlanned = closing ? closing.isSettled : current !== undefined;
  if (dependsOnActionIds && isPlanned) {
    const isSame =
      current?.dependsOnActionIds.join(",") === dependsOnActionIds.join(",");
    return isSame
      ? []
      : [
          {
            actionId: current?.id ?? `${runId}-close`,
            change: { kind: "set_resolution", to: "answered" },
            dependsOnActionIds,
            outcome: current ? "updated" : "proposed",
            reason: closing?.reason ?? current?.reason ?? "",
          },
        ];
  }
  return current
    ? [
        {
          actionId: current.id,
          change: current.change,
          outcome: "withdrawn",
          reason:
            closing?.isSettled === false
              ? closing.reason
              : "The replies no longer settle it.",
        },
      ]
    : [];
};

/**
 * The half of the propose block that moves the loop towards being resolved. It
 * finds out what can be done, decides what to do, and prepares that. What the
 * loop itself should say is left to `proposeActions`.
 */
export const proposeNextSteps = async ({
  events,
  linkedWork,
  loop,
  readPages,
  runId,
  snapshot,
}: {
  events: LoopEvent[];
  linkedWork: LinkedWork[];
  loop: Loop;
  /** The docs pages that may help. Only read when there is something to answer. */
  readPages: () => Promise<DocsPage[]>;
  runId: string;
  snapshot: LoopSnapshot;
}): Promise<{ actions: LoopActionOutcome[]; nextSteps: LoopNextSteps }> => {
  const replies = loop.actions.flatMap(({ change, ...action }) =>
    isLoopReply(change) ? [{ ...action, change }] : []
  );
  const waiting = replies.filter(({ status }) => status === "waiting");
  const actions: LoopActionOutcome[] = waiting.flatMap((action) => {
    const reason = obsoleteReason(action, loop);
    return reason
      ? [
          {
            actionId: action.id,
            change: action.change,
            outcome: "withdrawn",
            reason,
          },
        ]
      : [];
  });

  const concerns = loop.concerns.filter((concern) =>
    isUpForDecision(concern, { events, loop, replies })
  );
  const withClosing = (
    all: LoopActionOutcome[],
    closing: LoopNextSteps["closing"]
  ): LoopActionOutcome[] => [
    ...all,
    ...planClosing(settlingReplies(all, { loop, replies, snapshot }), {
      closing,
      loop,
      runId,
    }),
  ];
  if (concerns.length === 0) {
    return {
      actions: withClosing(actions, null),
      nextSteps: { answers: [], closing: null, decisions: [] },
    };
  }

  const pages = await readPages();
  const candidates = await Promise.all(
    concerns.map(async (concern) => {
      const about = replies.filter(
        ({ change }) => change.concernId === concern.id
      );
      const option: Option = {
        answers: await findAnswers(concern, { events, loop, pages }),
        concernId: concern.id,
        earlier: about.flatMap(({ change: { draft }, status, updatedAt }) =>
          status === "executed" || status === "rejected"
            ? [
                {
                  at: updatedAt,
                  draft,
                  status: status === "executed" ? "sent" : status,
                },
              ]
            : []
        ),
        waiting:
          about.find(({ status }) => status === "waiting")?.change ?? null,
      };
      return { concern, option };
    })
  );
  const options = candidates
    .map(({ option }) => option)
    .filter(
      ({ answers, waiting: draft }) => answers.answers.length > 0 || draft
    );
  const obsolete = new Set(actions.map(({ actionId }) => actionId));
  const { closing, decisions } =
    options.length > 0
      ? await decideNextSteps(options, {
          events,
          linkedWork,
          loop: {
            ...loop,
            actions: loop.actions.filter(({ id }) => !obsolete.has(id)),
          },
          snapshot,
        })
      : { closing: null, decisions: [] };

  const prepared = await Promise.all(
    candidates.map(async ({ concern, option }, index) => {
      const decision = decisions.find(
        ({ concernId }) => concernId === concern.id
      );
      const current = waiting.find(
        ({ change }) => change.concernId === concern.id
      );
      if (decision?.choice === "reply") {
        const change = await writeReply(concern, {
          answers: option.answers,
          current: option.waiting,
          events,
          loop,
        });
        return {
          actionId: current?.id ?? `${runId}-reply-${index + 1}`,
          change,
          dependsOnActionIds: [],
          outcome: current ? ("updated" as const) : ("proposed" as const),
          reason: decision.reason,
        };
      }
      return decision && current
        ? {
            actionId: current.id,
            change: current.change,
            outcome:
              decision.choice === "keep"
                ? ("kept" as const)
                : ("withdrawn" as const),
            reason: decision.reason,
          }
        : null;
    })
  );
  return {
    actions: withClosing(
      [...actions, ...prepared.filter((outcome) => outcome !== null)],
      closing
    ),
    nextSteps: {
      answers: candidates.map(({ option: { answers, concernId } }) => ({
        concernId,
        coverage: answers.coverage,
        missing: answers.missing,
        reason: answers.reason,
      })),
      closing,
      decisions,
    },
  };
};
