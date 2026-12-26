import { isDeepStrictEqual } from "node:util";

import type { LoopActionOutcome, LoopSnapshot } from "@workspace/schemas/loops";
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
      value: change?.kind === "set_priority" ? change.value : "medium",
    },
    resolution:
      change?.kind === "set_resolution" && change.value !== "unresolved"
        ? { reason, value: change.value }
        : {
            blocker: {
              reason: about("set_blocker"),
              value: change?.kind === "set_blocker" ? change.value : "us",
            },
            reason: about("set_resolution"),
            value: "unresolved",
          },
    title: {
      reason: about("set_title"),
      value: change?.kind === "set_title" ? change.value : title,
    },
  };
};

const runCase = async (
  input: ProposeCase
): Promise<LoopActionOutcome | undefined> => {
  const { action, isNothingNew, linked, name, threads, title } = input;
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
    events: events.map((event) => ({
      ...event,
      messageIds: isNothingNew ? [] : event.messageIds,
    })),
    linkedWork,
    loop: {
      ...loop,
      actions: [
        { ...action, dependsOnActionId: null, id: "action", updatedAt },
      ],
    },
    runId: "run",
    snapshot: toSnapshot(input),
  });
  return outcomes.find(({ change }) => change.kind === action.change.kind);
};

/** A new or updated action carries the belief, any other its own change. */
const isExpected = (
  { action, belief, expected }: ProposeCase,
  output: LoopActionOutcome | undefined
): boolean => {
  const isBelief = expected === "proposed" || expected === "updated";
  return (
    output?.outcome === expected &&
    isDeepStrictEqual(output.change, isBelief ? belief.change : action.change)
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
