import { isDeepStrictEqual } from "node:util";

import { isConcernEvent, loopChangeTarget } from "@workspace/schemas/loops";
import type {
  LoopActionOutcome,
  LoopRecordChange,
  LoopSnapshot,
} from "@workspace/schemas/loops";
import { createScorer, evalite } from "evalite";

import { proposeActions } from "../propose-actions";
import { proposeCases } from "./propose.dataset";
import type { ProposeCase } from "./propose.dataset";
import { toSnapshotInput } from "./snapshot-input";

const HALF_AN_HOUR_MS = 1_800_000;

/** A snapshot that says nothing but the case's belief about the action. */
const toSnapshot = ({ action, belief, title }: ProposeCase): LoopSnapshot => {
  const { change, reason } = belief;
  const about = (kind: ProposeCase["action"]["change"]["kind"]) =>
    action.change.kind === kind ? reason : "";
  return {
    evidence: {
      linkedWork: [],
      relatedDocs: [],
      relatedIssues: [],
      relatedPullRequests: [],
    },
    labels: {
      reason: about("add_label"),
      value: change?.kind === "add_label" ? [change.label] : [],
    },
    owed: [],
    priority: {
      reason: about("set_priority"),
      value: change?.kind === "set_priority" ? change.to : "medium",
    },
    resolution:
      change?.kind === "set_resolution" && change.to !== "unresolved"
        ? { reason, value: change.to }
        : {
            blocker: {
              reason: about("set_blocker"),
              value: change?.kind === "set_blocker" ? change.to : "us",
            },
            reason: about("set_resolution"),
            value: "unresolved",
          },
    title: {
      reason: about("set_title"),
      value: change?.kind === "set_title" ? change.to : title,
    },
  };
};

/** What an executed action left on the loop. */
const setOnLoop = ({ change, status }: ProposeCase["action"]) => {
  if (status !== "executed") {
    return {};
  }
  switch (change.kind) {
    case "set_priority": {
      return { priority: change.to };
    }
    case "set_blocker": {
      return { blocker: change.to };
    }
    case "set_resolution": {
      return { resolution: change.to };
    }
    case "set_title": {
      return { title: change.to };
    }
    case "add_label": {
      return { labels: [change.label] };
    }
    default: {
      return {};
    }
  }
};

const runCase = async (
  input: ProposeCase
): Promise<LoopActionOutcome | undefined> => {
  const { action, decided, isNothingNew, linked, name, threads, title } = input;
  const { events, linkedWork, loop } = toSnapshotInput({
    expected: { owed: [], resolution: "unresolved" },
    linked,
    name,
    threads,
    title,
  });
  const lastSentAt = Date.parse(
    loop.threads.at(-1)?.messages.at(-1)?.sentAt ?? ""
  );
  const updatedAt = new Date(
    lastSentAt + (isNothingNew ? HALF_AN_HOUR_MS : -HALF_AN_HOUR_MS)
  ).toISOString();
  const outcomes = await proposeActions({
    events: decided
      ? [decided]
      : events.filter(isConcernEvent).map((event) => ({
          ...event,
          messageIds: isNothingNew ? [] : event.messageIds,
        })),
    linkedWork,
    loop: {
      ...loop,
      ...setOnLoop(action),
      actions: [
        {
          ...action,
          dependsOnActionId: null,
          id: "action",
          isByPerson: false,
          isWrittenByPerson: false,
          sendAt: null,
          updatedAt,
        },
      ],
    },
    runId: "run",
    snapshot: toSnapshot(input),
  });
  const target = loopChangeTarget(action.change);
  return outcomes.find(({ change }) => loopChangeTarget(change) === target);
};

/** What the belief asks for when it only goes against what is on the loop. */
const undoing = ({ change }: ProposeCase["action"]): LoopRecordChange =>
  change.kind === "add_label"
    ? { kind: "remove_label", label: change.label }
    : { kind: "set_resolution", to: "unresolved" };

/** A new or updated action carries the belief, any other its own change. */
const isExpected = (
  { action, belief, expected }: ProposeCase,
  output: LoopActionOutcome | undefined
): boolean => {
  const isBelief = expected === "proposed" || expected === "updated";
  return (
    output?.outcome === expected &&
    isDeepStrictEqual(
      output.change,
      isBelief ? (belief.change ?? undoing(action)) : action.change
    )
  );
};

evalite<ProposeCase, LoopActionOutcome | undefined>("6. Propose", {
  columns: ({ input, output }) => [
    { label: "Case", value: input.name },
    { label: "Expected", value: input.expected },
    { label: "Outcome", value: output?.outcome },
    { label: "Reason", value: output?.reason },
  ],
  data: proposeCases.map((input) => ({ input })),
  scorers: [
    createScorer<ProposeCase, LoopActionOutcome | undefined>({
      description:
        "An action changes only with cause, and then it does. Has to reach 90%.",
      name: "Outcome",
      scorer: ({ input, output }) => (isExpected(input, output) ? 1 : 0),
    }),
  ],
  task: runCase,
  trialCount: 5,
});
