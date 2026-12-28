import { createScorer, evalite } from "evalite";

import { placeConcern } from "../place-concern";
import { placementCases } from "./placement.dataset";
import type { PlacementCase } from "./placement.dataset";

type Output = Awaited<ReturnType<typeof placeConcern>>;

/** The loop the concern was joined to, or linked to when that one is closed. */
const matchedLoop = ({ loop }: Output): string | null =>
  loop.kind === "joined" ? loop.id : loop.regressionOfLoopId;

/** Apart, so that cases with no loop to join don't count as joins found. */
const suites = {
  "3a. Placement, same thing": placementCases.filter(
    ({ expected }) => expected !== null
  ),
  "3b. Placement, only looks alike": placementCases.filter(
    ({ expected }) => expected === null
  ),
};

for (const [name, cases] of Object.entries(suites)) {
  evalite<PlacementCase, Output>(name, {
    columns: ({ input, output }) => [
      { label: "Case", value: input.name },
      { label: "Expected", value: input.expected ?? "its own" },
      { label: "Got", value: matchedLoop(output) ?? "its own" },
      { label: "Reason", value: output.reason },
    ],
    data: cases.map((input) => ({ input })),
    scorers: [
      createScorer<PlacementCase, Output>({
        description:
          "Never put in a loop about something else. Has to be 100%.",
        name: "No wrong merge",
        scorer: ({ input, output }) => {
          const matched = matchedLoop(output);
          return matched === null || matched === input.expected ? 1 : 0;
        },
      }),
      createScorer<PlacementCase, Output>({
        description: "Finds the loop when there is one. Has to reach 80%.",
        name: "Joins found",
        scorer: ({ input, output }) =>
          input.expected === null || matchedLoop(output) === input.expected
            ? 1
            : 0,
      }),
      createScorer<PlacementCase, Output>({
        description:
          "A closed loop is linked, never joined. An open one is joined.",
        name: "Closed loops stay closed",
        scorer: ({ input, output }) =>
          matchedLoop(output) === null ||
          (output.loop.kind === "opened") ===
            (input.loops[matchedLoop(output) ?? ""]?.closed ?? false)
            ? 1
            : 0,
      }),
    ],
    task: ({ concern, loops }) =>
      placeConcern(
        { ...concern, accountSpecific: false, state: "owed", updates: [] },
        Object.entries(loops).map(([id, { closed, gists, title }]) => ({
          gists,
          id,
          isOpen: !closed,
          title,
        }))
      ),
    // The model doesn't always answer the same, and one wrong merge is too many.
    trialCount: 3,
  });
}
