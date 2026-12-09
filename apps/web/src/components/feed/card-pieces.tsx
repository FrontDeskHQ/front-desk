/**
 * Pieces both card views use: the subject as pills, the pill stack, and the
 * "what happened + what matters now" paragraph.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import { cn } from "@workspace/ui/lib/utils";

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
 * The footer facts as pills: title, then (avatar) person, then company. Every
 * pill is primary text; nothing muted. Several companies → `PillStack`.
 */
export function SubjectLine({
  content,
  className,
}: {
  content: CardContent;
  className?: string;
}) {
  const { subject } = content;
  const [person] = subject.people;
  const single = subject.kind === "thread" && person;
  return (
    <div className={cn("flex min-w-0 items-center gap-1.5", className)}>
      <span className={cn(PILL, "min-w-0 shrink")}>
        <span className="truncate">{subject.title}</span>
      </span>
      {single ? (
        <>
          <span className={cn(PILL, "pl-[3px]")}>
            <Avatar variant="user" size="sm" fallback={person.name} />
            {person.name}
          </span>
          {person.company && (
            <span className={cn(PILL, "pl-[3px]")}>
              <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={person.company} />
              {person.company}
            </span>
          )}
        </>
      ) : (
        <PillStack items={subject.companies} />
      )}
    </div>
  );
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

/**
 * The shadow the pill in front casts on this one. A transparent pill-shaped
 * ghost sits exactly where the front pill's right end overlaps (10px in, as
 * `-ml-2.5`), and only its shadow shows. The pill's `overflow-hidden` clips
 * it, so the shadow lands on this pill and nowhere else. Gone on hover, when
 * the stack fans out.
 */
const STACK_SHADOW =
  "before:-inset-y-px before:pointer-events-none before:absolute before:right-[calc(100%-10px)] before:w-5 before:rounded-full before:shadow-[1px_0_4px_rgb(0_0_0/0.35)] before:content-[''] group-hover/stack:before:opacity-0";

/**
 * Several pills piled up: the first in front, each next one tucked 10px
 * under the one before. Every pill is as wide as its name. Hovering the
 * stack spreads them apart.
 */
export function PillStack({ items }: { items: string[] }) {
  const [front, ...rest] = items;
  if (!front) {
    return null;
  }
  return (
    <span
      className="group/stack flex shrink-0 items-center"
      aria-label={items.join(", ")}
    >
      <span
        className={cn(PILL, "relative pl-[3px]")}
        style={{ zIndex: items.length }}
      >
        <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={front} />
        {front}
      </span>
      {rest.map((item, i) => (
        <span
          key={item}
          className={cn(
            PILL,
            "relative -ml-2.5 overflow-hidden pl-[13px] group-hover/stack:ml-1.5 group-hover/stack:pl-[3px]",
            STACK_SHADOW
          )}
          style={{ zIndex: rest.length - i }}
        >
          <Avatar variant="org" size="sm" className={ORG_AVATAR} fallback={item} />
          {item}
        </span>
      ))}
    </span>
  );
}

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

