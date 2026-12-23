import type { ThreadSnapshot } from "../read-concerns";

type Message = ThreadSnapshot["messages"][number];

const TEAMMATE = "Sam (support)";

/** Turns "c: ..." and "t: ..." into messages. Roles are always known here. */
export const toMessages = (
  lines: string[],
  { customer = "Priya", firstNumber = 1 } = {}
): Message[] =>
  lines.map((line, index) => {
    const from = line.startsWith("t:") ? "team" : "customer";
    return {
      authorName: from === "team" ? TEAMMATE : customer,
      content: line.slice(2).trim(),
      from,
      id: `message-${firstNumber + index}`,
    };
  });
