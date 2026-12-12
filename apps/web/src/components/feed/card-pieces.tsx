/**
 * Pieces the card views share: the subject's face, the pill style, and the
 * "what happened + what matters now" paragraph.
 */

import { Avatar } from "@workspace/ui/components/avatar";

import type { CardContent, SubjectView } from "./card-content";

/** One customer → avatar. A group or PR → nothing. */
export function SubjectMark({ subject }: { subject: SubjectView }) {
  const [person] = subject.people;
  if (subject.kind === "thread" && person) {
    return <Avatar variant="user" size="md" fallback={person.name} />;
  }
  return null;
}

/**
 * `rounded-sm` is 6px in this theme, which turns a 12px org avatar into a
 * circle. 3px keeps it a rounded square at pill size. The fallback (the
 * colored initial) carries its own `rounded-sm` and Avatar doesn't take a
 * class for it, so the radius is set on the children too. `mr-[0.5px]`: a square
 * reads closer to its text than a circle does, so it gets 0.5px more room.
 */
export const ORG_AVATAR = "mr-[0.5px] rounded-[3px] *:rounded-[3px]";

export const PILL =
  "flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border bg-background-tertiary px-2 text-xs text-foreground-primary";

/** What happened (muted) + what matters now (primary), as one paragraph. */
export function Story({ content }: { content: CardContent }) {
  return (
    <p className="text-sm">
      {content.context && (
        <span className="text-foreground-secondary">{content.context} </span>
      )}
      <span
        className={
          content.tone === "receipt"
            ? "text-foreground-secondary"
            : "text-foreground-primary"
        }
      >
        {content.now}
      </span>
    </p>
  );
}

