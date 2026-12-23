import { createScorer, evalite } from "evalite";

import { workThread } from "../work-thread";
import { matchConcerns } from "./judge";
import { MemoryWorkspace } from "./memory-workspace";
import { pipelineCases, regressionCases } from "./pipeline.dataset";
import type { PipelineCase } from "./pipeline.dataset";

interface PlacedConcern {
  /** The expected loop this concern belongs in, or null when none fits. */
  belongsIn: string | null;
  loopId: string;
  loopTitle: string;
  regressionOfLoopId: string | null;
  state: string;
  thread: string;
}

const play = async ({
  loops,
  steps,
  threads,
}: PipelineCase): Promise<PlacedConcern[]> => {
  const workspace = new MemoryWorkspace();
  for (const step of steps) {
    if ("resolveLoopsOf" in step) {
      workspace.resolveLoopsOf(step.resolveLoopsOf);
    } else {
      const work = await workThread(
        workspace.receive(step.thread, step.messages),
        workspace.findLoops
      );
      workspace.save(step.thread, work);
    }
  }

  const placed = await Promise.all(
    Object.entries(threads).map(async ([thread, expected]) => {
      const names = Object.keys(expected);
      // A withdrawn concern the case doesn't name was raised again since.
      const expectsWithdrawn = Object.values(expected).includes("withdrawn");
      const concerns = workspace
        .concernsOf(thread)
        .filter(({ state }) => expectsWithdrawn || state !== "withdrawn");
      const matches = await matchConcerns(
        names.map((name) => loops[name] ?? name),
        concerns.map(({ gist }) => gist)
      );
      return concerns.map(({ loopId, state }, index) => {
        const loop = workspace.loops.get(loopId);
        return {
          belongsIn: names[matches.indexOf(index)] ?? null,
          loopId,
          loopTitle: loop?.title ?? "",
          regressionOfLoopId: loop?.regressionOfLoopId ?? null,
          state,
          thread,
        };
      });
    })
  );
  return placed.flat();
};

/** Loops that hold concerns which don't belong together. */
const wrongMerges = (output: PlacedConcern[]): string[] =>
  Object.values(Object.groupBy(output, ({ loopId }) => loopId))
    .filter(
      (concerns = []) =>
        concerns.length > 1 &&
        (concerns.some(({ belongsIn }) => belongsIn === null) ||
          new Set(concerns.map(({ belongsIn }) => belongsIn)).size > 1)
    )
    .map((concerns) => concerns?.[0]?.loopTitle ?? "");

/** Every two threads that should share a loop, and whether they do. */
const joins = ({ threads }: PipelineCase, output: PlacedConcern[]) => {
  const loopOf = (thread: string, name: string) =>
    output.find(
      (concern) => concern.thread === thread && concern.belongsIn === name
    )?.loopId;
  const names = Object.keys(threads);
  return names.flatMap((a, index) =>
    names.slice(index + 1).flatMap((b) =>
      Object.keys(threads[a] ?? {})
        .filter((name) => name in (threads[b] ?? {}))
        .map((name) => {
          const loopId = loopOf(a, name);
          return {
            found: loopId !== undefined && loopId === loopOf(b, name),
            join: `${name}: ${a} + ${b}`,
          };
        })
    )
  );
};

/** Which closed loop each loop brings back, by name, such as "again > first". */
const regressionLinks = (output: PlacedConcern[]): string[] => {
  const nameOf = (loopId: string) =>
    output.find((concern) => concern.loopId === loopId)?.belongsIn;
  return [
    ...new Set(
      output.flatMap(({ belongsIn, regressionOfLoopId }) =>
        regressionOfLoopId
          ? [`${belongsIn} > ${nameOf(regressionOfLoopId)}`]
          : []
      )
    ),
  ].toSorted();
};

/** The thread's concerns as text, such as "dark owed, slackLate owed". */
const describe = (concerns: [string | null, string][]): string =>
  concerns
    .map(([name, state]) => `${name} ${state}`)
    .toSorted()
    .join(", ");

const suites = {
  "4a. Pipeline": pipelineCases,
  "4b. Pipeline, closed loops that come back": regressionCases,
};

for (const [name, cases] of Object.entries(suites)) {
  evalite<PipelineCase, PlacedConcern[]>(name, {
    columns: ({ input, output }) => [
      { label: "Case", value: input.name },
      {
        label: "Loops",
        value: Object.values(
          Object.groupBy(output, ({ loopId }) => loopId)
        ).map(
          (concerns = []) =>
            `${concerns[0]?.loopTitle}: ${concerns.map(({ belongsIn, state, thread }) => `${thread} ${belongsIn} ${state}`).join(", ")}`
        ),
      },
    ],
    data: cases.map((input) => ({ input })),
    scorers: [
      createScorer<PipelineCase, PlacedConcern[]>({
        description:
          "No loop holds concerns about different things. Has to be 100%.",
        name: "No wrong merge",
        scorer: ({ output }) => {
          const wrong = wrongMerges(output);
          return { metadata: wrong, score: wrong.length === 0 ? 1 : 0 };
        },
      }),
      createScorer<PipelineCase, PlacedConcern[]>({
        description:
          "Share of the thread pairs that should share a loop that do. Has to reach 80%.",
        name: "Joins found",
        scorer: ({ input, output }) => {
          const wanted = joins(input, output);
          const missed = wanted.filter(({ found }) => !found);
          return {
            metadata: missed.map(({ join }) => join),
            score: wanted.length === 0 ? 1 : 1 - missed.length / wanted.length,
          };
        },
      }),
      createScorer<PipelineCase, PlacedConcern[]>({
        description:
          "Threads that end with exactly the right concerns, in the right states.",
        name: "Concerns and states",
        scorer: ({ input, output }) => {
          const wrong = Object.entries(input.threads).filter(
            ([thread, expected]) => {
              const found = output.filter(
                (concern) => concern.thread === thread
              );
              return (
                describe(Object.entries(expected)) !==
                describe(
                  found.map(({ belongsIn, state }) => [belongsIn, state])
                )
              );
            }
          );
          return {
            metadata: wrong.map(([thread]) => thread),
            score: 1 - wrong.length / Object.keys(input.threads).length,
          };
        },
      }),
      createScorer<PipelineCase, PlacedConcern[]>({
        description:
          "A loop that brings back a closed one is linked to it, and no other loop is.",
        name: "Regressions linked",
        scorer: ({ input, output }) => {
          const expected = Object.entries(input.regressions ?? {})
            .map(([loop, closed]) => `${loop} > ${closed}`)
            .toSorted();
          const links = regressionLinks(output);
          return {
            metadata: links,
            score: links.join(",") === expected.join(",") ? 1 : 0,
          };
        },
      }),
    ],
    task: play,
    trialCount: 3,
  });
}
