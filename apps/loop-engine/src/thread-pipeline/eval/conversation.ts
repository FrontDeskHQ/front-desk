import type { ThreadSnapshot } from "../read-concerns";

type Message = ThreadSnapshot["messages"][number];

const TEAMMATE = "Sam (support)";
const FIRST_SENT_AT = Date.UTC(2026, 11, 14, 9);

/** Turns "c: ..." and "t: ..." into messages. Roles are always known here. */
export const toMessages = (
  lines: string[],
  { customer = "Priya", firstNumber = 1, startsAfter = 0 } = {}
): Message[] =>
  lines.map((line, index) => {
    const from = line.startsWith("t:") ? "team" : "customer";
    return {
      authorId: from === "team" ? TEAMMATE : customer,
      authorName: from === "team" ? TEAMMATE : customer,
      content: line.slice(2).trim(),
      from,
      id: `message-${firstNumber + index}`,
      sentAt: new Date(
        FIRST_SENT_AT + (startsAfter + index) * 3_600_000
      ).toISOString(),
    };
  });
