import type { InferLiveObject } from "@live-state/sync";
import { isThreadOpen, loopPrioritySchema } from "@workspace/schemas/loops";
import type { Status } from "@workspace/ui/components/indicator";
import type { schema } from "api/schema";
import { addDays, differenceInDays } from "date-fns";

export const DAYS_UNTIL_DELETION = 30;

export function calculateDeletionDate(): Date {
  return addDays(new Date(), DAYS_UNTIL_DELETION);
}

export function getDaysUntilDeletion(deletedAt: Date | null): number | null {
  if (!deletedAt) {
    return null;
  }
  return Math.ceil(differenceInDays(deletedAt, new Date()));
}

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/i;

export type ParsedThreadParam =
  | { kind: "ulid"; id: string }
  | { kind: "shortId"; shortId: number };

export function parseThreadParam(raw: string): ParsedThreadParam | null {
  if (ULID_RE.test(raw)) {
    return { kind: "ulid", id: raw.toLowerCase() };
  }
  const m = raw.match(/^(\d+)(?:-.*)?$/);
  if (m) {
    return { kind: "shortId", shortId: Number(m[1]) };
  }
  return null;
}

export function slugifyThreadName(name: string): string {
  const words = name
    .normalize("NFKD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9\s-]/g, "")
    .split(/[\s-]+/)
    .filter(Boolean);
  let out = "";
  for (let i = 0; i < Math.min(words.length, 8); i++) {
    const next = out ? `${out}-${words[i]}` : words[i];
    if (next.length > 64) {
      break;
    }
    out = next;
  }
  return out;
}

export function buildThreadParam(thread: {
  id: string;
  shortId: number | null;
  name: string;
}): string {
  if ((thread.shortId ?? null) === null) {
    return thread.id;
  }
  const slug = slugifyThreadName(thread.name);
  return slug ? `${thread.shortId}-${slug}` : String(thread.shortId);
}

/**
 * What a thread query has to include for {@link getThreadStatus},
 * {@link getThreadPriority}, {@link getThreadLabels}, {@link getThreadLoops}
 * and {@link getThreadOwners}.
 */
export const includeThreadLoops = {
  concerns: {
    include: {
      loop: {
        include: {
          concerns: { include: { thread: true } },
          labels: { include: { label: true } },
          owner: true,
        },
      },
    },
  },
} as const;

type ThreadWithLoops = InferLiveObject<
  typeof schema.thread,
  typeof includeThreadLoops
>;

/** Never stored: it follows from the thread's loops, so nobody sets it. */
export const getThreadStatus = (
  thread: Pick<ThreadWithLoops, "concerns">
): Status => (isThreadOpen(thread) ? "open" : "closed");

/** Lowest first. */
const PRIORITIES: readonly string[] = loopPrioritySchema.options;

/**
 * The highest priority of the thread's loops, from 1 (low) to 4 (urgent). 0
 * when no loop has one.
 */
export const getThreadPriority = (
  thread: Pick<ThreadWithLoops, "concerns">
): number =>
  Math.max(
    0,
    ...thread.concerns.map(
      ({ loop }) => PRIORITIES.indexOf(loop?.priority ?? "") + 1
    )
  );

/** Every label on the thread's loops, each once. */
export const getThreadLabels = (thread: Pick<ThreadWithLoops, "concerns">) => {
  const labels = thread.concerns
    .flatMap(({ loop }) => loop?.labels ?? [])
    .filter(({ enabled, label }) => enabled && label?.enabled)
    .map(({ label }) => label);

  return [...new Map(labels.map((label) => [label.id, label])).values()].sort(
    (a, b) => a.name.localeCompare(b.name)
  );
};

/** The loops the thread raised something in, each once. Usually one. */
export const getThreadLoops = (thread: Pick<ThreadWithLoops, "concerns">) => [
  ...new Map(
    thread.concerns.flatMap(({ loop }) => (loop ? [[loop.id, loop]] : []))
  ).values(),
];

/** Everybody who owns one of the thread's loops, each once. */
export const getThreadOwners = (thread: Pick<ThreadWithLoops, "concerns">) => [
  ...new Map(
    getThreadLoops(thread).flatMap(({ owner }) =>
      owner ? [[owner.id, owner]] : []
    )
  ).values(),
];

/** Threads with the same priority keep their order. */
export const sortByPriority = <T extends Pick<ThreadWithLoops, "concerns">>(
  threads: readonly T[],
  direction: "asc" | "desc"
): T[] =>
  threads.toSorted((a, b) => {
    const difference = getThreadPriority(a) - getThreadPriority(b);
    return direction === "asc" ? difference : -difference;
  });
