// The Agent's rich text on feed cards. The Agent writes mentions explicitly
// instead of the UI guessing names in plain strings:
//
//   @{person:<author id>|Priya}    a customer
//   @{teammate:<author id>|Maya}   someone on the team
//   @{issue:<external key>}        an engineering issue
//   @{pr:<external key>}           a pull request
//   @{since:<ISO date>}            a time, worded when it is shown: "since
//                                  yesterday" would be wrong the day after
//
// People, issues and pull requests render as chips with a hover card, which
// holds what the sentence doesn't say: their thread, or an issue's status.
//
// Rule: one chip per entity per card. A repeat mention reads as a plain word,
// also across two `AgentText`s, with `exclude`.

import { Link } from "@tanstack/react-router";
import { formatExternalEntityLabel } from "@workspace/schemas/external-issue";
import { Avatar } from "@workspace/ui/components/avatar";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@workspace/ui/components/hover-card";
import { cn } from "@workspace/ui/lib/utils";
import { GitPullRequest } from "lucide-react";

import { buildThreadParam } from "~/utils/thread";

import { customerOf, threadsOf, useFeedData } from "./feed-loop";
import type { ExternalEntity, FeedAuthor, FeedLoop } from "./feed-loop";
import { sinceWords } from "./times";

type MentionKind = "person" | "teammate" | "issue" | "pr";
interface Mention {
  key: string;
  kind: MentionKind;
  label: string | undefined;
}
type Token = string | Mention;

const MENTION = /@\{(person|teammate|issue|pr|since):([^}|]+)(?:\|([^}]+))?\}/g;

const parse = (text: string): Token[] => {
  const out: Token[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION)) {
    const [whole, kind, key = "", label] = match;
    if (match.index > last) {
      out.push(text.slice(last, match.index));
    }
    out.push(
      kind === "since"
        ? sinceWords(new Date(key))
        : { key, kind: kind as MentionKind, label }
    );
    last = match.index + whole.length;
  }
  if (last < text.length) {
    out.push(text.slice(last));
  }
  return out;
};

const idOf = ({ key, kind }: Mention): string => `${kind}:${key}`;

/** Every mention id in `text`, for deduping chips across `AgentText`s. */
export const mentionIds = (text: string): Set<string> =>
  new Set(
    parse(text).flatMap((token) =>
      typeof token === "string" ? [] : [idOf(token)]
    )
  );

const authorOf = (loop: FeedLoop, id: string): FeedAuthor | undefined =>
  threadsOf(loop)
    .flatMap(({ author, messages }) => [
      author,
      ...messages.map((message) => message.author),
    ])
    .find((author) => author.id === id);

/** What a mention points to. Null when it isn't in the browser (any more). */
type Target =
  | { author: FeedAuthor; kind: "person" }
  | { entity: ExternalEntity; kind: "work" }
  | null;

const useTarget = (mention: Mention, loop: FeedLoop): Target => {
  const { entities } = useFeedData();
  if (mention.kind === "issue" || mention.kind === "pr") {
    const entity = entities.get(mention.key);
    return entity ? { entity, kind: "work" } : null;
  }
  const author = authorOf(loop, mention.key);
  return author ? { author, kind: "person" } : null;
};

const labelOf = ({ key, kind, label }: Mention, target: Target): string => {
  if (target?.kind === "work") {
    return formatExternalEntityLabel(target.entity);
  }
  if (kind === "issue" || kind === "pr") {
    return key.split(":").at(-1) ?? key;
  }
  return label ?? target?.author.name ?? "Somebody";
};

export function AgentText({
  exclude,
  loop,
  text,
}: {
  /** Mentions already shown as chips elsewhere in the card. */
  exclude?: ReadonlySet<string>;
  loop: FeedLoop;
  text: string;
}) {
  const seen = new Set(exclude);
  return (
    <span>
      {parse(text).map((token, i) => {
        if (typeof token === "string") {
          return <span key={i}>{token}</span>;
        }
        const isRepeat = seen.has(idOf(token));
        seen.add(idOf(token));
        return (
          <MentionText
            key={i}
            isRepeat={isRepeat}
            loop={loop}
            mention={token}
          />
        );
      })}
    </span>
  );
}

function MentionText({
  isRepeat,
  loop,
  mention,
}: {
  isRepeat: boolean;
  loop: FeedLoop;
  mention: Mention;
}) {
  const target = useTarget(mention, loop);
  const label = labelOf(mention, target);
  if (isRepeat || !target) {
    return <span>{label}</span>;
  }
  // The row turns pointer events off (the whole row expands on click), so the
  // chip turns them back on to get its hover card. A soft pill (2026-12-11)
  // so it reads as hoverable; picked over dotted underline, outline pill,
  // medium weight and link tint.
  const chip = (
    <span
      data-mention
      className="pointer-events-auto cursor-default whitespace-nowrap rounded-md bg-foreground-primary/[0.07] py-px pr-1 pl-0.5 text-foreground-primary hover:bg-foreground-primary/[0.13]"
    >
      <MentionMark mention={mention} target={target} />
      {label}
    </span>
  );
  return (
    <HoverCard>
      <HoverCardTrigger delay={150} render={chip} />
      <HoverCardContent className="w-72" side="bottom" align="start">
        {target.kind === "person" ? (
          <PersonCard author={target.author} loop={loop} />
        ) : (
          <WorkCard entity={target.entity} />
        )}
      </HoverCardContent>
    </HoverCard>
  );
}

/** Avatar for people, an icon for PRs, nothing for issues. */
function MentionMark({
  mention,
  target,
}: {
  mention: Mention;
  target: NonNullable<Target>;
}) {
  if (target.kind === "person") {
    // `overflow-hidden` makes the box's bottom edge its baseline (otherwise it
    // takes the baseline of the avatar's initial and sinks). Then 3px below the
    // text baseline centers a 16px avatar on the cap height of 14px text.
    return (
      <span className="mr-1 inline-block overflow-hidden align-[-3px]">
        <Avatar variant="user" size="md" fallback={target.author.name} />
      </span>
    );
  }
  return mention.kind === "pr" ? (
    <GitPullRequest className="mr-0.5 inline-block size-3.5 align-[-2px] text-foreground-secondary" />
  ) : null;
}

const SUB = "text-xs text-foreground-secondary";

function PersonCard({ author, loop }: { author: FeedAuthor; loop: FeedLoop }) {
  const threads = threadsOf(loop).filter(
    (thread) => customerOf(thread).id === author.id
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Avatar variant="user" size="lg" fallback={author.name} />
        <div className="flex flex-col">
          <span>{author.name}</span>
          {author.userId && <span className={SUB}>On your team</span>}
        </div>
      </div>
      {threads.map((thread) => (
        <Link
          key={thread.id}
          to="/app/threads/$id"
          params={{ id: buildThreadParam(thread) }}
          className={cn(SUB, "hover:text-foreground-primary")}
        >
          {thread.shortId !== null && `#${thread.shortId} · `}
          {thread.name}
        </Link>
      ))}
    </div>
  );
}

const statusOf = ({ draft, merged, state }: ExternalEntity): string => {
  if (merged) {
    return "Merged";
  }
  if (state === "open") {
    return draft ? "Draft" : "Open";
  }
  return "Closed";
};

function WorkCard({ entity }: { entity: ExternalEntity }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        {entity.type === "pull_request" && (
          <GitPullRequest className="size-3.5 text-foreground-secondary" />
        )}
        <a
          href={entity.url}
          target="_blank"
          rel="noreferrer"
          className="hover:underline"
        >
          {formatExternalEntityLabel(entity)}
        </a>
        <span className="rounded-full border px-1.5 text-foreground-secondary text-xs">
          {statusOf(entity)}
        </span>
      </div>
      <span className={SUB}>{entity.title}</span>
    </div>
  );
}
