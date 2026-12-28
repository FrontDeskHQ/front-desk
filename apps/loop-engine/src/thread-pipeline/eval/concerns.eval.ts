import { createScorer, evalite } from "evalite";

import { readConcerns } from "../read-concerns";
import { concernCases } from "./concerns.dataset";
import type { ConcernCase } from "./concerns.dataset";
import { toMessages } from "./conversation";
import { findBadLines, matchConcerns } from "./judge";

const run = async ({ known = [], messages: lines, newCount }: ConcernCase) => {
  const messages = toMessages(lines);
  return await readConcerns({
    concerns: known.map(({ partialReply, ...concern }, index) => ({
      ...concern,
      accountSpecific: false,
      id: `known-${index}`,
      loopId: `loop-${index}`,
      partialReplies: partialReply
        ? [
            {
              messageId: messages[partialReply.message]?.id ?? "",
              missing: partialReply.missing,
            },
          ]
        : [],
    })),
    messageIds: messages.slice(-(newCount ?? lines.length)).map(({ id }) => id),
    messages,
    number: known.length > 0 ? 2 : 1,
    organizationId: "eval",
    outcome: "ready",
    threadId: "thread",
    threadTitle: "",
  });
};

const evaluate = async (input: ConcernCase) => {
  const reading = await run(input);
  const messages = toMessages(input.messages);
  const updates = [...reading.changes, ...reading.newConcerns].flatMap(
    (concern) => concern.updates
  );
  const [matches, badLines] = await Promise.all([
    matchConcerns(
      input.expected.new.map(({ about }) => about),
      reading.newConcerns.map(({ gist, title }) => `${title}. ${gist}`)
    ),
    findBadLines(
      input.messages,
      updates.map(({ messageId, text }) => {
        const index = messages.findIndex(({ id }) => id === messageId);
        return {
          author: messages[index]?.from ?? "",
          message: input.messages[index] ?? "",
          text,
        };
      })
    ),
  ]);
  return { badLines, lineCount: updates.length, matches, ...reading };
};

type Output = Awaited<ReturnType<typeof evaluate>>;
const scorer = (
  name: string,
  description: string,
  score: (input: ConcernCase, output: Output) => number
) =>
  createScorer<ConcernCase, Output>({
    description,
    name,
    scorer: ({ input, output }) => score(input, output),
  });

const share = (checks: boolean[]): number =>
  checks.length === 0 ? 1 : checks.filter(Boolean).length / checks.length;

const has = (text: string | undefined, wanted: string[] = []): boolean =>
  wanted.every((part) => text?.toLowerCase().includes(part.toLowerCase()));

/**
 * Each scorer only makes sense for some cases. A case without anything to find
 * would count as found and hide the ones that were missed, so they are apart.
 */
const suites = {
  "1a. Concerns to find": concernCases.filter(
    ({ expected }) => expected.new.length > 0
  ),
  "1b. Nothing new to find": concernCases.filter(
    ({ expected }) => expected.new.length === 0
  ),
};

for (const [name, cases] of Object.entries(suites)) {
  evalite<ConcernCase, Output>(name, {
    columns: ({ input, output }) => [
      { label: "Case", value: input.name },
      {
        label: "New",
        value: output.newConcerns.map(
          ({ gist, state }) => `[${state}] ${gist}`
        ),
      },
      { label: "Changes", value: output.changes },
      { label: "Bad lines", value: output.badLines },
    ],
    data: cases.map((input) => ({ input })),
    scorers: [
      scorer(
        "Concerns found",
        "Share of the expected new concerns that were found. Has to reach 90%.",
        (_, { matches }) => share(matches.map((match) => match !== null))
      ),
      scorer(
        "Nothing invented",
        "No new concern beyond the expected ones.",
        (_, { matches, newConcerns }) =>
          newConcerns.length > matches.filter((match) => match !== null).length
            ? 0
            : 1
      ),
      scorer(
        "State",
        "Every new and known concern is owed, current or withdrawn as expected.",
        ({ expected, known = [] }, { changes, matches, newConcerns }) =>
          share([
            ...expected.new.flatMap(({ state }, index) => {
              const found = newConcerns[matches[index] ?? -1];
              return found ? [found.state === state] : [];
            }),
            ...(expected.known ?? []).map((state, index) => {
              const change = changes.find(
                ({ concernId }) => concernId === `known-${index}`
              );
              return (change?.state ?? known[index]?.state) === state;
            }),
          ])
      ),
      scorer(
        "Follow-ups",
        "Known concerns the customer comes back to, and no others, are followed up.",
        ({ expected, known = [] }, { changes }) =>
          share(
            known.map((_, index) => {
              const change = changes.find(
                ({ concernId }) => concernId === `known-${index}`
              );
              return (
                (change?.followUpMessageIds ?? []).length > 0 ===
                (expected.followedUp ?? []).includes(index)
              );
            })
          )
      ),
      scorer(
        "Update types",
        "The history says what the customer's last message did.",
        ({ expected }, { changes }) =>
          share(
            Object.entries(expected.followedUpAs ?? {}).map(
              ([index, type]) =>
                changes
                  .find(({ concernId }) => concernId === `known-${index}`)
                  ?.updates.findLast((update) => update.type !== "team_replied")
                  ?.type === type
            )
          )
      ),
      scorer(
        "History lines",
        "Each line says the substance of its message, and nothing else.",
        (_, { badLines, lineCount }) =>
          lineCount === 0 ? 1 : 1 - badLines.length / lineCount
      ),
      scorer(
        "Replies",
        "Known concerns the team writes about, and no others. They wake the loop.",
        ({ expected, known = [] }, { changes }) =>
          share(
            known.map((_, index) => {
              const change = changes.find(
                ({ concernId }) => concernId === `known-${index}`
              );
              return (
                (change?.replyMessageIds ?? []).length > 0 ===
                (expected.repliedTo ?? []).includes(index)
              );
            })
          )
      ),
      scorer(
        "Gist keeps the facts",
        "Error texts, versions and limits that identify the concern survive.",
        ({ expected, known = [] }, { changes, matches, newConcerns }) =>
          share([
            ...expected.new.flatMap(({ keeps }, index) => {
              const found = newConcerns[matches[index] ?? -1];
              return found && keeps ? [has(found.gist, keeps)] : [];
            }),
            ...Object.entries(expected.rewritten ?? {}).map(
              ([index, keeps]) => {
                const change = changes.find(
                  ({ concernId }) => concernId === `known-${index}`
                );
                return has(change?.gist ?? known[Number(index)]?.gist, keeps);
              }
            ),
          ])
      ),
      scorer(
        "Account specific",
        "Requests about one account are told apart, since they skip matching.",
        ({ expected, known = [] }, { changes, matches, newConcerns }) =>
          share([
            ...known.map((_, index) => {
              const change = changes.find(
                ({ concernId }) => concernId === `known-${index}`
              );
              return (
                (change?.accountSpecific ?? false) ===
                (expected.knownAccountSpecific ?? []).includes(index)
              );
            }),
            ...expected.new.flatMap(({ accountSpecific = false }, index) => {
              const found = newConcerns[matches[index] ?? -1];
              return found ? [found.accountSpecific === accountSpecific] : [];
            }),
          ])
      ),
    ],
    task: evaluate,
    trialCount: 3,
  });
}
