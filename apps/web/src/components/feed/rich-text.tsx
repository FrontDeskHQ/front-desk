/**
 * The Agent's rich text on feed cards. The Agent writes mentions explicitly,
 * `@{kind:key|label}`, instead of the UI guessing names in plain strings:
 *
 *   @{person:Priya Nair|Priya}   a customer (key = full name)
 *   @{company:Lumen Health}      a customer's company
 *   @{teammate:Maya}             someone on the user's team
 *   @{issue:ENG-412}             an engineering issue
 *   @{pr:874}                    a pull request (label defaults to "PR #874")
 *
 * Each mention renders as a chip with a hover card. The hover card is where
 * facts the sentence doesn't say live: a person's company and thread, an
 * issue's status, a PR's author and age.
 *
 * Rule: one chip per entity per card. `AgentText` takes every segment of the
 * card at once, so a repeat mention reads as a plain word.
 */

import { Avatar } from "@workspace/ui/components/avatar";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@workspace/ui/components/hover-card";
import { cn } from "@workspace/ui/lib/utils";
import { GitPullRequest } from "lucide-react";

import { MOCK_TEAMMATES } from "./mock-loops";
import type { FeedLoop } from "./mock-loops";

type MentionKind = "person" | "company" | "teammate" | "issue" | "pr";
type Mention = { kind: MentionKind; key: string; label: string };
type Token = string | Mention;

const MENTION =
  /@\{(person|company|teammate|issue|pr):([^}|]+)(?:\|([^}]+))?\}/g;

function parse(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION)) {
    const [whole, kind, key, label] = m;
    if (m.index > last) {
      out.push(text.slice(last, m.index));
    }
    if (kind && key) {
      out.push({
        key,
        kind: kind as MentionKind,
        label: label ?? (kind === "pr" ? `PR #${key}` : key),
      });
    }
    last = m.index + whole.length;
  }
  if (last < text.length) {
    out.push(text.slice(last));
  }
  return out;
}

/** Every mention id in `text`, for deduping chips across `AgentText`s. */
export function mentionIds(text: string): Set<string> {
  return new Set(
    parse(text).flatMap((t) =>
      typeof t === "string" ? [] : [`${t.kind}:${t.key}`]
    )
  );
}

/** Several segments of one card, each with its own class, chips deduped. */
export function AgentText({
  loop,
  segments,
  exclude,
}: {
  loop: FeedLoop;
  segments: { text: string; className?: string }[];
  /**
   * Mentions already shown as chips elsewhere in the card; these render as
   * plain words. Read-only: render must not mutate shared state (StrictMode
   * renders twice).
   */
  exclude?: ReadonlySet<string>;
}) {
  const seen = new Set(exclude);
  return (
    <>
      {segments.map((segment, s) => (
        <span key={s} className={segment.className}>
          {s > 0 && " "}
          {parse(segment.text).map((t, i) => {
            if (typeof t === "string") {
              return <span key={i}>{t}</span>;
            }
            const id = `${t.kind}:${t.key}`;
            if (seen.has(id)) {
              return <span key={i}>{t.label}</span>;
            }
            seen.add(id);
            return <MentionChip key={i} mention={t} loop={loop} />;
          })}
        </span>
      ))}
    </>
  );
}

function MentionChip({ mention, loop }: { mention: Mention; loop: FeedLoop }) {
  // The row turns pointer events off (the whole row expands on click), so the
  // chip turns them back on to get its hover card. A soft pill (2026-12-11)
  // so it reads as hoverable; picked over dotted underline, outline pill,
  // medium weight and link tint.
  const chip = (
    <span
      data-mention
      className="pointer-events-auto cursor-default whitespace-nowrap rounded-md bg-foreground-primary/[0.07] py-px pr-1 pl-0.5 text-foreground-primary hover:bg-foreground-primary/[0.13]"
    >
      <MentionMark mention={mention} />
      {mention.label}
    </span>
  );
  return (
    <HoverCard>
      <HoverCardTrigger delay={150} render={chip} />
      <HoverCardContent className="w-72" side="bottom" align="start">
        <MentionCard mention={mention} loop={loop} />
      </HoverCardContent>
    </HoverCard>
  );
}

const ORG_MARK = "rounded-[4px] *:rounded-[4px]";

/** Avatar for people and companies, an icon for PRs, nothing for issues. */
function MentionMark({ mention }: { mention: Mention }) {
  // `overflow-hidden` makes the box's bottom edge its baseline (otherwise it
  // takes the baseline of the avatar's initial and sinks). Then 3px below the
  // text baseline centers a 16px avatar on the cap height of 14px text.
  const wrap = "mr-1 inline-block overflow-hidden align-[-3px]";
  switch (mention.kind) {
    case "person":
    case "teammate": {
      return (
        <span className={wrap}>
          <Avatar
            variant="user"
            size="md"
            fallback={MOCK_TEAMMATES[mention.key]?.name ?? mention.key}
          />
        </span>
      );
    }
    case "company": {
      return (
        <span className={wrap}>
          <Avatar
            variant="org"
            size="md"
            className={ORG_MARK}
            fallback={mention.key}
          />
        </span>
      );
    }
    case "pr": {
      return (
        <GitPullRequest className="mr-0.5 inline-block size-3.5 align-[-2px] text-foreground-secondary" />
      );
    }
    case "issue": {
      return null;
    }
    default: {
      return null;
    }
  }
}

function MentionCard({ mention, loop }: { mention: Mention; loop: FeedLoop }) {
  const row = "flex items-center gap-2";
  const sub = "text-xs text-foreground-secondary";
  switch (mention.kind) {
    case "person": {
      const thread = loop.threads.find((t) => t.customer.name === mention.key);
      return (
        <div className="flex flex-col gap-2">
          <div className={row}>
            <Avatar variant="user" size="lg" fallback={mention.key} />
            <div className="flex flex-col">
              <span>{mention.key}</span>
              <span className={sub}>{thread?.customer.company}</span>
            </div>
          </div>
          {thread && (
            <div className={sub}>
              #{thread.shortId} · {thread.title}
            </div>
          )}
        </div>
      );
    }
    case "company": {
      const threads = loop.threads.filter(
        (t) => (t.customer.company ?? t.customer.name) === mention.key
      );
      return (
        <div className="flex flex-col gap-2">
          <div className={row}>
            <Avatar
              variant="org"
              size="lg"
              className="rounded-[5px] *:rounded-[5px]"
              fallback={mention.key}
            />
            <span>{mention.key}</span>
          </div>
          {threads.map((t) => (
            <div key={t.id} className={sub}>
              {t.customer.name} · #{t.shortId} {t.title}
            </div>
          ))}
        </div>
      );
    }
    case "teammate": {
      const mate = MOCK_TEAMMATES[mention.key];
      return (
        <div className={row}>
          <Avatar
            variant="user"
            size="lg"
            fallback={mate?.name ?? mention.key}
          />
          <div className="flex flex-col">
            <span>{mate?.name ?? mention.key}</span>
            <span className={sub}>
              {mate?.role ?? "Teammate"}
              {loop.issue ? ` · on ${loop.issue.key}` : ""}
            </span>
          </div>
        </div>
      );
    }
    case "issue": {
      const shipped = loop.kind === "fix_shipped";
      return (
        <div className="flex flex-col gap-1">
          <div className={row}>
            <span>{mention.key}</span>
            <span
              className={cn(
                "rounded-full border px-1.5 text-xs",
                shipped ? "text-emerald-500" : "text-foreground-secondary"
              )}
            >
              {shipped ? "Shipped" : "In progress"}
            </span>
          </div>
          <span className={sub}>{loop.issue?.title}</span>
        </div>
      );
    }
    case "pr": {
      const pr = loop.subject.kind === "pr" ? loop.subject : null;
      const days = pr
        ? Math.round((Date.now() - pr.openedAt) / 86_400_000)
        : null;
      return (
        <div className="flex flex-col gap-1">
          <div className={row}>
            <GitPullRequest className="size-3.5 text-emerald-500" />
            <span>
              PR #{mention.key} · {pr?.title}
            </span>
          </div>
          <span className={sub}>
            by {pr?.author} · open {days}d · review requested
          </span>
        </div>
      );
    }
    default: {
      return null;
    }
  }
}
