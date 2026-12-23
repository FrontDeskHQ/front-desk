import { createScorer, evalite } from "evalite";

import { workThread } from "../work-thread";
import { MemoryWorkspace } from "./memory-workspace";
import { pipelineCases } from "./pipeline.dataset";
import type { PipelineCase } from "./pipeline.dataset";

interface PlacedConcern {
  gist: string;
  loopId: string;
  loopTitle: string;
  state: string;
}
type Output = Record<string, PlacedConcern[]>;

const play = async ({ steps, threads }: PipelineCase): Promise<Output> => {
  const workspace = new MemoryWorkspace();
  for (const { messages, thread } of steps) {
    const work = await workThread(
      workspace.receive(thread, messages),
      workspace.findLoops
    );
    workspace.save(thread, work);
  }
  return Object.fromEntries(
    Object.keys(threads).map((thread) => [
      thread,
      workspace.concernsOf(thread).map(({ gist, loopId, state }) => ({
        gist,
        loopId,
        loopTitle: workspace.loops.get(loopId)?.title ?? "",
        state,
      })),
    ])
  );
};

/** Every pair of threads, with the loops they share and should share. */
const pairs = ({ threads }: PipelineCase, output: Output) => {
  const names = Object.keys(threads);
  return names.flatMap((a, index) =>
    names.slice(index + 1).map((b) => {
      const loopsOfB = new Set(output[b]?.map(({ loopId }) => loopId));
      const shared = new Set(
        output[a]?.map(({ loopId }) => loopId).filter((id) => loopsOfB.has(id))
      );
      return {
        expected: Object.keys(threads[a] ?? {}).filter(
          (loop) => loop in (threads[b] ?? {})
        ).length,
        shared: shared.size,
        threads: `${a} + ${b}`,
      };
    })
  );
};

const states = (values: string[]) => values.toSorted().join(", ");

evalite<PipelineCase, Output>("4. Pipeline", {
  columns: ({ input, output }) => [
    { label: "Case", value: input.name },
    {
      label: "Loops",
      value: Object.entries(
        Object.groupBy(
          Object.entries(output).flatMap(([thread, concerns]) =>
            concerns.map((concern) => ({ ...concern, thread }))
          ),
          ({ loopId, loopTitle }) => `${loopTitle} (${loopId.slice(-4)})`
        )
      ).map(
        ([loop, concerns = []]) =>
          `${loop}: ${concerns.map(({ state, thread }) => `${thread} ${state}`).join(", ")}`
      ),
    },
  ],
  data: pipelineCases.map((input) => ({ input })),
  scorers: [
    createScorer<PipelineCase, Output>({
      description:
        "No two threads share a loop they shouldn't. Has to be 100%.",
      name: "No wrong merge",
      scorer: ({ input, output }) => {
        const wrong = pairs(input, output).filter(
          ({ expected, shared }) => shared > expected
        );
        return {
          metadata: wrong.map(({ threads }) => threads),
          score: wrong.length === 0 ? 1 : 0,
        };
      },
    }),
    createScorer<PipelineCase, Output>({
      description:
        "Share of the pairs that should share a loop that do. Has to reach 80%.",
      name: "Joins found",
      scorer: ({ input, output }) => {
        const wanted = pairs(input, output).filter(
          ({ expected }) => expected > 0
        );
        const missed = wanted.filter(
          ({ expected, shared }) => shared < expected
        );
        return {
          metadata: missed.map(({ threads }) => threads),
          score: wanted.length === 0 ? 1 : 1 - missed.length / wanted.length,
        };
      },
    }),
    createScorer<PipelineCase, Output>({
      description: "Threads that end with the right number of concerns.",
      name: "Concerns per thread",
      scorer: ({ input, output }) => {
        const wrong = Object.entries(input.threads).filter(
          ([thread, loops]) =>
            output[thread]?.length !== Object.keys(loops).length
        );
        return {
          metadata: wrong.map(([thread]) => thread),
          score: 1 - wrong.length / Object.keys(input.threads).length,
        };
      },
    }),
    createScorer<PipelineCase, Output>({
      description: "Threads whose concerns end in the right states.",
      name: "States",
      scorer: ({ input, output }) => {
        const wrong = Object.entries(input.threads).filter(
          ([thread, loops]) =>
            states(Object.values(loops)) !==
            states((output[thread] ?? []).map(({ state }) => state))
        );
        return {
          metadata: wrong.map(([thread]) => thread),
          score: 1 - wrong.length / Object.keys(input.threads).length,
        };
      },
    }),
  ],
  task: play,
  trialCount: 3,
});
