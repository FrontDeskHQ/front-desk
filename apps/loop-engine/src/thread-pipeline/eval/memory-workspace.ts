import { isLoopOpen } from "@workspace/schemas/loops";
import type { ConcernState, LoopResolution } from "@workspace/schemas/loops";

import { rankLoops, SIMILAR_CONCERNS } from "../find-loops";
import type { LoopCandidate } from "../place-concern";
import type { ThreadSnapshot } from "../read-concerns";
import type { ThreadWork } from "../work-thread";
import { toMessages } from "./conversation";

interface StoredConcern {
  accountSpecific: boolean;
  gist: string;
  id: string;
  loopId: string;
  state: ConcernState;
  threadId: string;
}

const ORGANIZATION_ID = "eval";

const similarity = (a: number[], b: number[]): number =>
  a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);

/**
 * A workspace that lives in memory, so evals run the real pipeline and models
 * without a database. It keeps what the API and the vector index would.
 */
export class MemoryWorkspace {
  readonly concerns = new Map<string, StoredConcern>();
  readonly loops = new Map<
    string,
    {
      regressionOfLoopId: string | null;
      resolution: LoopResolution;
      title: string;
    }
  >();
  readonly #messages = new Map<string, ThreadSnapshot["messages"]>();
  readonly #runs = new Map<string, number>();
  /** Like the index, keeps a vector for every gist a concern has had. */
  readonly #vectors = new Map<string, number[][]>();

  /** Adds messages to a thread and returns what its next run would be given. */
  receive(threadId: string, lines: string[]): ThreadSnapshot {
    const before = this.#messages.get(threadId) ?? [];
    const added = toMessages(lines, {
      customer: `Customer ${threadId}`,
      firstNumber: before.length + 1,
    });
    const messages = [...before, ...added];
    this.#messages.set(threadId, messages);
    const number = (this.#runs.get(threadId) ?? 0) + 1;
    this.#runs.set(threadId, number);
    return {
      concerns: this.concernsOf(threadId).map((concern) => ({
        ...concern,
        partialReplies: [],
      })),
      messageIds: added.map((message) => message.id),
      messages,
      number,
      organizationId: ORGANIZATION_ID,
      outcome: "ready",
      threadId,
      threadTitle: "",
    };
  }

  concernsOf(threadId: string): StoredConcern[] {
    return [...this.concerns.values()].filter(
      (concern) => concern.threadId === threadId
    );
  }

  findLoops = (
    vector: number[],
    thread: ThreadSnapshot
  ): Promise<LoopCandidate[]> => {
    // Like the index: the limit is on vectors, and a concern can have several.
    const points = [...this.concerns.values()]
      .flatMap((concern) =>
        (this.#vectors.get(concern.id) ?? []).map((other) => ({
          concern,
          score: similarity(vector, other),
        }))
      )
      .toSorted((a, b) => b.score - a.score)
      .slice(0, SIMILAR_CONCERNS);
    const similar = [...new Set(points.map(({ concern }) => concern))];
    const loops = [...this.loops].flatMap(([id, { resolution, title }]) => {
      const inLoop = [...this.concerns.values()].filter(
        (concern) => concern.loopId === id
      );
      const matched = similar.filter(
        (concern) => concern.loopId === id && !concern.accountSpecific
      );
      return matched.length > 0
        ? [
            {
              concerns: matched,
              id,
              isOpen: isLoopOpen({ concerns: inLoop, resolution }),
              title,
            },
          ]
        : [];
    });
    return Promise.resolve(
      rankLoops(
        loops,
        similar.map((concern) => concern.id),
        thread
      )
    );
  };

  save(threadId: string, work: ThreadWork): void {
    for (const { concernId, vector } of work.toIndex) {
      this.#vectors.set(concernId, [
        ...(this.#vectors.get(concernId) ?? []),
        vector,
      ]);
    }
    for (const change of work.concernChanges) {
      const { accountSpecific, concernId, gist, state } = change;
      const concern = this.concerns.get(concernId);
      if (concern) {
        this.concerns.set(concernId, {
          ...concern,
          accountSpecific,
          gist,
          state,
        });
      }
    }
    for (const placement of work.placements) {
      const { accountSpecific, concernId, gist, loop, state } = placement;
      if (loop.kind === "opened") {
        this.loops.set(loop.id, {
          regressionOfLoopId: loop.regressionOfLoopId,
          resolution: "unresolved",
          title: loop.title,
        });
      }
      this.concerns.set(concernId, {
        accountSpecific,
        gist,
        id: concernId,
        loopId: loop.id,
        state,
        threadId,
      });
    }
  }

  /** Delivers every loop the thread is in, and tells everyone in them. */
  resolveLoopsOf(threadId: string): void {
    for (const { loopId } of this.concernsOf(threadId)) {
      const loop = this.loops.get(loopId);
      if (loop) {
        this.loops.set(loopId, { ...loop, resolution: "delivered" });
      }
      for (const concern of this.concerns.values()) {
        if (concern.loopId === loopId && concern.state === "owed") {
          this.concerns.set(concern.id, { ...concern, state: "current" });
        }
      }
    }
  }
}
