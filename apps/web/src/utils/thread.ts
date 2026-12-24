import { isThreadOpen } from "@workspace/schemas/loops";
import type { Status } from "@workspace/ui/components/indicator";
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

/** What a thread query has to include for {@link getThreadStatus}. */
export const includeThreadStatus = {
  concerns: {
    include: {
      loop: { include: { concerns: { include: { thread: true } } } },
    },
  },
} as const;

/** Never stored: it follows from the thread's loops, so nobody sets it. */
export const getThreadStatus = (
  thread: Parameters<typeof isThreadOpen>[0]
): Status => (isThreadOpen(thread) ? "open" : "closed");
