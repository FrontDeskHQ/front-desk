import { createScorer, evalite } from "evalite";

import { embedGists } from "../../lib/model";
import { MAX_CANDIDATES } from "../find-loops";
import type { LoopCandidate } from "../place-concern";
import { MemoryWorkspace } from "./memory-workspace";
import { searchCases, searchCorpus } from "./search.dataset";

type Case = (typeof searchCases)[number];

const loadWorkspace = async () => {
  const workspace = new MemoryWorkspace();
  const concerns = await embedGists(
    Object.entries(searchCorpus).map(([key, gist]) => ({ gist, key }))
  );
  for (const { gist, key, vector } of concerns) {
    workspace.save(key, {
      concernChanges: [],
      placements: [
        {
          accountSpecific: false,
          candidates: [],
          concernId: key,
          gist,
          loop: {
            id: key,
            kind: "opened",
            regressionOfLoopId: null,
            title: gist,
          },
          reason: "",
          state: "owed",
          updates: [],
        },
      ],
      rejected: [],
      toIndex: [
        {
          concernId: key,
          gist,
          organizationId: "eval",
          vector,
        },
      ],
    });
  }
  return workspace;
};

let loaded: Promise<MemoryWorkspace> | undefined;

const positionOf = (loops: LoopCandidate[], { loop }: Case): number =>
  loops.findIndex(({ id }) => id === loop);

evalite<Case, LoopCandidate[]>("2. Search", {
  columns: ({ input, output }) => [
    { label: "Query", value: input.query },
    { label: "Expected", value: input.loop },
    { label: "Position", value: positionOf(output, input) + 1 || "missing" },
    { label: "Found", value: output.map(({ id }) => id).join(", ") },
  ],
  data: searchCases.map((input) => ({ input })),
  scorers: [
    createScorer<Case, LoopCandidate[]>({
      description: `The right loop is one of the ${MAX_CANDIDATES} the Agent gets to choose from.`,
      name: "Found",
      scorer: ({ input, output }) => (positionOf(output, input) === -1 ? 0 : 1),
    }),
    createScorer<Case, LoopCandidate[]>({
      description: "The right loop comes first.",
      name: "Found first",
      scorer: ({ input, output }) => (positionOf(output, input) === 0 ? 1 : 0),
    }),
  ],
  task: async ({ query }) => {
    loaded ??= loadWorkspace();
    const workspace = await loaded;
    const [embedded] = await embedGists([{ gist: query }]);
    return await workspace.findLoops(
      embedded?.vector ?? [],
      workspace.receive("query", [])
    );
  },
});
