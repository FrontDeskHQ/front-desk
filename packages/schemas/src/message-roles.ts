import z from "zod";

/**
 * The values of `message.origin` that mean *FrontDesk composed this message*:
 *
 * - `agent_read` — a proposed reply a human accepted. Sent as the accepting
 *   human.
 * - `agent_auto` — a reply the Agent sent autonomously. Sent as the thread's
 *   assignee (ADR 0017); no human saw it first.
 *
 * The two are separate because a human's accept and the Agent acting alone
 * read differently to whoever comes along next.
 *
 * A *subset* of the column, not its full range: connector ingest writes the
 * provider name there (`"discord"`, …) and a message typed in the app writes
 * nothing. So the column stays a free string —
 * parse against this to ask "did we send it?", never to validate the field.
 */
export const messageOriginSchema = z.enum(["agent_read", "agent_auto"]);
export type MessageOrigin = z.infer<typeof messageOriginSchema>;

/** Whether FrontDesk itself composed and sent this message. */
export const isFrontDeskOriginated = (
  origin: string | null | undefined
): boolean => messageOriginSchema.safeParse(origin).success;

/**
 * `message.origin` as a *caller* may set it: a free string (connector ingest
 * writes the provider name) with the FrontDesk-composed values fenced off,
 * so no caller can pass its own message off as the Agent's.
 * Only `send-reply.ts` stamps them, and it inserts directly rather than through a
 * public mutation.
 *
 * Shared by every public write path that accepts an origin — one guard, so a
 * new path cannot quietly reopen the hole.
 */
export const callerOriginSchema = z
  .string()
  .nullable()
  .optional()
  .refine((origin) => !isFrontDeskOriginated(origin), {
    message: "ORIGIN_RESERVED",
  });
