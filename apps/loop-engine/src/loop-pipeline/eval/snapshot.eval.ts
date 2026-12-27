import type { LoopSnapshot } from "@workspace/schemas/loops";
import { createScorer, evalite } from "evalite";

import { buildSnapshot } from "../build-snapshot";
import { toSnapshotInput } from "./snapshot-input";
import { snapshotCases } from "./snapshot.dataset";
import type { SnapshotCase } from "./snapshot.dataset";

const blockerOf = ({ resolution }: LoopSnapshot) =>
  resolution.value === "unresolved" ? resolution.blocker.value : undefined;

const owedOf = ({ owed }: LoopSnapshot): number[] =>
  owed.map(({ concernId }) => Number(concernId.replace("concern-", "")));

const isSame = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((item) => b.includes(item));

const scorer = (
  name: string,
  description: string,
  isRight: (
    expected: SnapshotCase["expected"],
    input: SnapshotCase,
    output: LoopSnapshot
  ) => boolean
) =>
  createScorer<SnapshotCase, LoopSnapshot>({
    description,
    name,
    scorer: ({ input, output }) =>
      isRight(input.expected, input, output) ? 1 : 0,
  });

const columns = ({
  input,
  output,
}: {
  input: SnapshotCase;
  output: LoopSnapshot;
}) => [
  { label: "Case", value: input.name },
  { label: "Resolution", value: output.resolution },
  { label: "Owed", value: output.owed },
  { label: "Title", value: output.title },
  { label: "Priority", value: output.priority },
  { label: "Labels", value: output.labels },
];

evalite<SnapshotCase, LoopSnapshot>("5a. Snapshot", {
  columns,
  data: snapshotCases.map((input) => ({ input })),
  scorers: [
    scorer(
      "Resolution",
      "How the loop stands, whatever its linked work suggests. Has to reach 95%.",
      (expected, _, output) => output.resolution.value === expected.resolution
    ),
    scorer(
      "Blocker",
      "Who has to move next. Has to reach 90%.",
      (expected, _, output) => blockerOf(output) === expected.blocker
    ),
    scorer(
      "Owed",
      "Exactly the concerns due a message. Has to reach 90%.",
      (expected, _, output) => isSame(owedOf(output), expected.owed)
    ),
    scorer(
      "Witness",
      "What shows that it is resolved. Has to reach 90%.",
      (expected, _, { resolution }) =>
        !expected.witness ||
        ("witness" in resolution &&
          resolution.witness?.kind === expected.witness)
    ),
    scorer(
      "Title",
      "Stays as it is unless it names the wrong thing.",
      (expected, { title }, output) =>
        expected.title
          ? expected.title.every((part) =>
              output.title.value.toLowerCase().includes(part)
            )
          : output.title.value === title
    ),
  ],
  task: (input) => buildSnapshot(toSnapshotInput(input)),
  trialCount: 3,
});

evalite<SnapshotCase, LoopSnapshot>("5b. Snapshot, priority and labels", {
  columns,
  data: snapshotCases
    .filter(({ expected }) => expected.labels ?? expected.priority)
    .map((input) => ({ input })),
  scorers: [
    scorer(
      "Priority",
      "Follows how much it hurts, not how upset the customer sounds.",
      (expected, _, output) =>
        expected.priority?.includes(output.priority.value) ?? true
    ),
    scorer("Labels", "The labels that describe it.", (expected, _, output) =>
      expected.labels
        ? isSame(
            output.labels.value.map(({ name }) => name),
            expected.labels
          )
        : true
    ),
  ],
  task: (input) => buildSnapshot(toSnapshotInput(input)),
  trialCount: 3,
});
