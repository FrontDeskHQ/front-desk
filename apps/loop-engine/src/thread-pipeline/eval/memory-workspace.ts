import { isLoopOpen } from "@workspace/schemas/loops";
import type { ConcernState, LoopResolution } from "@workspace/schemas/loops";

import { rankLoops } from "../find-loops";
import type { LoopCandidate } from "../place-concern";
import type { ThreadSnapshot } from "../read-concerns";
import type { ThreadWork } from "../work-thread";
import { toMessages } from "./conversation";

interface StoredConcern {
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
    { resolution: LoopResolution; title: string }
  >();
  readonly #messages = new Map<string, ThreadSnapshot["messages"]>();
  readonly #runs = new Map<string, number>();
  readonly #vectors = new Map<string, number[]>();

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
      concerns: this.concernsOf(threadId),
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
    const similar = [...this.concerns.values()]
      .filter((concern) => concern.threadId !== thread.threadId)
      .toSorted((a, b) => this.#score(vector, b) - this.#score(vector, a))
      .slice(0, 40);
    const loops = [...this.loops].map(([id, loop]) => ({
      concerns: similar.filter((concern) => concern.loopId === id),
      id,
      isOpen: isLoopOpen(
        loop.resolution,
        [...this.concerns.values()]
          .filter((concern) => concern.loopId === id)
          .map((concern) => concern.state)
      ),
      title: loop.title,
    }));
    return Promise.resolve(
      rankLoops(
        loops.filter((loop) => loop.concerns.length > 0),
        similar.map((concern) => concern.id),
        thread
      )
    );
  };

  save(threadId: string, work: ThreadWork): void {
    for (const { concernId, vector } of work.toIndex) {
      this.#vectors.set(concernId, vector);
    }
    for (const { concernId, gist, state } of work.concernChanges) {
      const concern = this.concerns.get(concernId);
      if (concern) {
        this.concerns.set(concernId, { ...concern, gist, state });
      }
    }
    for (const { concernId, gist, loop, state } of work.placements) {
      if (loop.kind === "opened") {
        this.loops.set(loop.id, {
          resolution: "unresolved",
          title: loop.title,
        });
      }
      this.concerns.set(concernId, {
        gist,
        id: concernId,
        loopId: loop.id,
        state,
        threadId,
      });
    }
  }

  #score(vector: number[], concern: StoredConcern): number {
    return similarity(vector, this.#vectors.get(concern.id) ?? []);
  }
}
