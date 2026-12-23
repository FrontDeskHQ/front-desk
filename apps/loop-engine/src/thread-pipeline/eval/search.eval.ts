import { createScorer, evalite } from "evalite";

import { embedTexts } from "../../lib/model";
import { MAX_CANDIDATES } from "../find-loops";
import type { LoopCandidate } from "../place-concern";
import { MemoryWorkspace } from "./memory-workspace";
import { searchCases, searchCorpus } from "./search.dataset";

type Case = (typeof searchCases)[number];

const loadWorkspace = async () => {
  const workspace = new MemoryWorkspace();
  const entries = Object.entries(searchCorpus);
  const vectors = await embedTexts(entries.map(([, gist]) => gist));
  for (const [index, [key, gist]] of entries.entries()) {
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
        },
      ],
      rejected: [],
      toIndex: [
        {
          concernId: key,
          organizationId: "eval",
          vector: vectors[index] ?? [],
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
    const [vector = []] = await embedTexts([query]);
    return await workspace.findLoops(vector, workspace.receive("query", []));
  },
});
