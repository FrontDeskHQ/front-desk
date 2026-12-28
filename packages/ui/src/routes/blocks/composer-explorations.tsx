import { createFileRoute } from "@tanstack/react-router";
import {
  Composer,
  ComposerAvatar,
  ComposerBand,
  ComposerBody,
  ComposerChannelIcon,
  ComposerCard,
  ComposerField,
  ComposerFieldInput,
  ComposerFooter,
  ComposerInput,
  ComposerLabel,
  ComposerQuote,
  ComposerQuoteHeader,
  ComposerQuoteText,
  ComposerSentence,
  ComposerSentencePart,
  composerPlatformColors,
} from "@workspace/ui/components/blocks/composer";
import type { ComposerChannel } from "@workspace/ui/components/blocks/composer";
import { Editor } from "@workspace/ui/components/blocks/tiptap";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { cn } from "@workspace/ui/lib/utils";
import { parse } from "@workspace/utils/md-tiptap";
import { ChevronDown, ChevronRight, CornerDownRight } from "lucide-react";
import { useId, useState } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";

import { DocSection } from "../-components/doc-kit";

// Design explorations for how a draft says where it goes. Prototype only:
// each variant renders the same scenario so they compare side by side.
// Nothing here is part of the block's API yet.

export const Route = createFileRoute(
  "/blocks/composer-explorations" as unknown as "/blocks/composer-explorations"
)({
  component: RouteComponent,
});

// ---------------------------------------------------------------------------
// Scenarios: one draft, one destination each
// ---------------------------------------------------------------------------

type Kind =
  | "email-new"
  | "email-reply"
  | "slack-thread"
  | "slack-channel"
  | "github"
  | "linear"
  | "slack-dm-empty";

interface Parent {
  author: string;
  time: string;
  text: string;
}

interface Scenario {
  kind: Kind;
  label: string;
  channel: ComposerChannel;
  person: string;
  /** Email address, channel, repo or team: the container. */
  space: string;
  /** The thing inside the space: thread, PR, issue. */
  item?: string;
  subject?: string;
  subjectEditable?: boolean;
  parent?: Parent;
  /** Short name of the place, for pills and tabs. */
  place: string;
  /** The verb on the send button. */
  send: string;
  /** Other places the same person can be reached. */
  alternatives: { channel: ComposerChannel; place: string }[];
  draft: string | null;
  placeholder?: string;
}

const CSV_PARENT: Parent = {
  author: "Lena Ortiz",
  text: "CSV exports over 10k rows time out after 30s and the download stalls at 99%. This blocks our month-end reporting. Any update?",
  time: "Mon 9:42 AM",
};

export const SCENARIOS: Scenario[] = [
  {
    alternatives: [
      { channel: "slack", place: "Thread" },
      { channel: "slack", place: "#acme-support" },
    ],
    channel: "email",
    draft:
      "Hi Lena,\n\nThe fix for large CSV exports shipped this morning. Exports over 10k rows now stream, so the 30s timeout is gone. Could you try your month-end export again and let me know?",
    kind: "email-new",
    label: "New email",
    person: "Lena Ortiz",
    place: "Email",
    send: "Send email",
    space: "lena@acme.com",
    subject: "Your CSV exports are fixed",
    subjectEditable: true,
  },
  {
    alternatives: [{ channel: "slack", place: "Thread" }],
    channel: "email",
    draft:
      "Hi Priya,\n\nYour March invoices have been re-issued and the duplicates voided. You don't need to do anything on your side.",
    item: "Duplicate invoices for March",
    kind: "email-reply",
    label: "Email reply",
    parent: {
      author: "Priya Nair",
      text: "We were charged twice for March. Can you void one of them before our finance close on Friday?",
      time: "Tue 4:10 PM",
    },
    person: "Priya Nair",
    place: "Email",
    send: "Send reply",
    space: "priya@lumenhealth.com",
    subject: "Re: Duplicate invoices for March",
  },
  {
    alternatives: [
      { channel: "slack", place: "#acme-support" },
      { channel: "email", place: "Email" },
    ],
    channel: "slack",
    draft:
      "Hey Lena, the fix shipped this morning. Exports over 10k rows stream now. Mind trying your month-end export again?",
    item: "CSV exports over 10k rows time out",
    kind: "slack-thread",
    label: "Slack thread",
    parent: CSV_PARENT,
    person: "Lena Ortiz",
    place: "Thread",
    send: "Reply in thread",
    space: "#acme-support",
  },
  {
    alternatives: [
      { channel: "slack", place: "Thread" },
      { channel: "email", place: "Email" },
    ],
    channel: "slack",
    draft:
      "Heads up: CSV exports over 10k rows were timing out. The fix shipped this morning, so month-end exports should work again.",
    kind: "slack-channel",
    label: "Slack channel",
    person: "Lena Ortiz",
    place: "#acme-support",
    send: "Post",
    space: "#acme-support",
  },
  {
    alternatives: [{ channel: "email", place: "Email" }],
    channel: "github",
    draft:
      "Acme hit this in production (exports over 10k rows). Could we get this reviewed today? Happy to test on their workspace.",
    item: "#874 Stream CSV exports",
    kind: "github",
    label: "GitHub PR",
    person: "Ana Silva",
    place: "PR #874",
    send: "Comment",
    space: "acme/web",
  },
  {
    alternatives: [{ channel: "slack", place: "DM" }],
    channel: "linear",
    draft:
      "Two more customers reported this today (Acme, Globex). Bumping to urgent. Is anyone on it?",
    item: "ENG-377 Exports time out over 10k rows",
    kind: "linear",
    label: "Linear issue",
    person: "Maya Brooks",
    place: "ENG-377",
    send: "Comment",
    space: "Engineering",
  },
  {
    alternatives: [{ channel: "linear", place: "ENG-377" }],
    channel: "slack",
    draft: null,
    kind: "slack-dm-empty",
    label: "No draft",
    person: "Maya Brooks",
    place: "DM",
    placeholder:
      "The Agent couldn't tell what's blocking ENG-377. Write your nudge…",
    send: "Send",
    space: "Direct message",
  },
];

/** Platform colors: the block's, shared by every variant that tints. */
const PLATFORM: Record<ComposerChannel, { color: string }> = {
  discord: { color: composerPlatformColors.discord },
  email: { color: composerPlatformColors.email },
  github: { color: composerPlatformColors.github },
  linear: { color: composerPlatformColors.linear },
  slack: { color: composerPlatformColors.slack },
  thread: { color: composerPlatformColors.thread },
};

const platformStyle = (s: Scenario) =>
  ({ "--platform": PLATFORM[s.channel].color }) as CSSProperties;

const firstName = (name: string) => name.split(" ")[0];

/** The block's old To row, removed 2026-12-16; kept here for the rejected variants. */
function ComposerHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-1.5 px-3 pt-2.5 text-sm",
        className
      )}
      {...props}
    />
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function Draft({ s, className }: { s: Scenario; className?: string }) {
  return (
    <ComposerBody>
      <Editor initialValue={s.draft ? parse(s.draft) : undefined}>
        <ComposerInput
          className={className}
          placeholder={s.placeholder ?? "Write a message…"}
        />
      </Editor>
    </ComposerBody>
  );
}

function Quote({ parent }: { parent: Parent }) {
  return (
    <ComposerQuote>
      <ComposerQuoteHeader>
        <ComposerAvatar name={parent.author} />
        {parent.author}
        <time>{parent.time}</time>
      </ComposerQuoteHeader>
      <ComposerQuoteText>{parent.text}</ComposerQuoteText>
    </ComposerQuote>
  );
}

function AlsoSend({ s }: { s: Scenario }) {
  const id = useId();
  if (s.kind !== "slack-thread") {
    return null;
  }
  return (
    <label
      htmlFor={id}
      className="mr-auto flex items-center gap-1.5 pl-1 text-foreground-secondary text-xs"
    >
      <Checkbox id={id} />
      Also send to {s.space}
    </label>
  );
}

/** A primary button tinted with the platform color. */
function PlatformButton({ s, children }: { s: Scenario; children: ReactNode }) {
  return (
    <Button
      size="sm"
      variant="primary"
      style={platformStyle(s)}
      className="text-white! before:bg-(--platform)! hover:before:bg-(--platform)/90! [--surface-frame-ring-color:color-mix(in_oklch,var(--platform)_60%,transparent)]!"
    >
      {children}
    </Button>
  );
}

/** A subject row that is editable for new emails and fixed for replies. */
function Subject({ s, className }: { s: Scenario; className?: string }) {
  if (!s.subject) {
    return null;
  }
  return s.subjectEditable ? (
    <ComposerFieldInput
      aria-label="Subject"
      defaultValue={s.subject}
      className={className}
    />
  ) : (
    <span className={cn("truncate text-foreground-secondary", className)}>
      {s.subject}
    </span>
  );
}

// ---------------------------------------------------------------------------
// A. Colored chrome
// ---------------------------------------------------------------------------

function chromeTitle(s: Scenario) {
  switch (s.kind) {
    case "email-new": {
      return (
        <>
          New email to <b>{s.person}</b>
          <span className="opacity-70">{s.space}</span>
        </>
      );
    }
    case "email-reply": {
      return (
        <>
          Reply to <b>{s.person}</b>
          <span className="opacity-70">{s.space}</span>
        </>
      );
    }
    case "slack-thread": {
      return (
        <>
          <b>{s.space}</b>
          <span className="opacity-70">Thread with {firstName(s.person)}</span>
        </>
      );
    }
    case "slack-channel": {
      return <b>{s.space}</b>;
    }
    case "slack-dm-empty": {
      return (
        <>
          <b>{s.person}</b>
          <span className="opacity-70">Direct message</span>
        </>
      );
    }
    default: {
      return (
        <>
          <b>{s.item}</b>
          <span className="opacity-70">{s.space}</span>
        </>
      );
    }
  }
}

function ChromeVariant({ s }: { s: Scenario }) {
  return (
    <div
      style={platformStyle(s)}
      className="w-full max-w-xl rounded-lg bg-(--platform) p-1 pt-0 shadow-sm"
    >
      <div className="flex h-8 items-center gap-2 px-2 text-white text-xs [&_b]:font-medium">
        <ComposerChannelIcon
          channel={s.channel}
          className="size-3.5 text-white"
        />
        {chromeTitle(s)}
        <button
          type="button"
          className="ml-auto flex items-center gap-0.5 rounded px-1.5 py-0.5 text-white/80 hover:bg-white/15 hover:text-white"
        >
          Change
          <ChevronDown className="size-3" />
        </button>
      </div>
      <ComposerCard className="rounded-md border-0">
        {s.subject && (
          <ComposerField className="border-b pb-2.5">
            <Subject s={s} className="font-medium" />
          </ComposerField>
        )}
        {s.parent && s.kind === "slack-thread" && <Quote parent={s.parent} />}
        <Draft s={s} />
        <ComposerFooter>
          <AlsoSend s={s} />
          <PlatformButton s={s}>{s.send}</PlatformButton>
        </ComposerFooter>
      </ComposerCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// B. Sentence
// ---------------------------------------------------------------------------

function Token({ children }: { children: ReactNode }) {
  return (
    <button
      type="button"
      className="rounded-sm font-medium text-foreground-primary underline decoration-foreground-tertiary decoration-dotted underline-offset-4 hover:bg-background-tertiary hover:decoration-solid"
    >
      {children}
    </button>
  );
}

function sentence(s: Scenario) {
  const who = <Token>{s.person}</Token>;
  switch (s.kind) {
    case "email-new": {
      return (
        <>
          Email {who} at <Token>{s.space}</Token>
        </>
      );
    }
    case "email-reply": {
      return <>Reply to {who}'s email</>;
    }
    case "slack-thread": {
      return (
        <>
          Reply to {who} in <Token>the thread</Token> in{" "}
          <Token>{s.space}</Token>
        </>
      );
    }
    case "slack-channel": {
      return (
        <>
          Post in <Token>{s.space}</Token> for {who}
        </>
      );
    }
    case "github": {
      return (
        <>
          Comment on <Token>{s.place}</Token> in {s.space} for {who}
        </>
      );
    }
    case "linear": {
      return (
        <>
          Comment on <Token>{s.place}</Token> for {who}
        </>
      );
    }
    default: {
      return <>Message {who} directly on Slack</>;
    }
  }
}

function SentenceVariant({ s }: { s: Scenario }) {
  return (
    <ComposerCard className="w-full max-w-xl">
      <ComposerHeader className="gap-1 text-foreground-secondary">
        <ComposerChannelIcon channel={s.channel} className="mr-0.5" />
        <p>{sentence(s)}</p>
      </ComposerHeader>
      {s.parent && (
        <p className="flex items-center gap-1 px-3 pt-1 text-foreground-tertiary text-xs">
          <CornerDownRight className="size-3 shrink-0" />
          <span className="truncate">"{s.parent.text}"</span>
        </p>
      )}
      {s.subject && (
        <ComposerField className="pt-3">
          <Subject s={s} className="font-medium text-base" />
        </ComposerField>
      )}
      <Draft s={s} />
      <ComposerFooter>
        <AlsoSend s={s} />
        <Button size="sm" variant="primary">
          {s.send}
        </Button>
      </ComposerFooter>
    </ComposerCard>
  );
}

// ---------------------------------------------------------------------------
// C. As it will land: dressed like the destination
// ---------------------------------------------------------------------------

function MessageRow({
  name,
  time,
  children,
}: {
  name: string;
  time?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-2.5 px-3 pt-3">
      <ComposerAvatar name={name} className="mt-0.5 size-7" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-baseline gap-1.5 text-sm">
          <span className="font-semibold">{name}</span>
          {time && (
            <span className="text-foreground-tertiary text-xs">{time}</span>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

function NativeChat({ s }: { s: Scenario }) {
  const inThread = s.kind === "slack-thread";
  return (
    <ComposerCard className="w-full max-w-xl overflow-hidden">
      <div className="flex h-9 items-center gap-1.5 border-b px-3 text-sm">
        <ComposerChannelIcon channel={s.channel} />
        <span className="font-semibold">
          {s.kind === "slack-dm-empty" ? s.person : s.space}
        </span>
        {inThread && (
          <span className="text-foreground-tertiary text-xs">Thread</span>
        )}
      </div>
      {inThread && s.parent && (
        <>
          <MessageRow name={s.parent.author} time={s.parent.time}>
            <p className="text-foreground-secondary text-sm">{s.parent.text}</p>
          </MessageRow>
          <div className="mx-3 mt-3 flex items-center gap-2 text-foreground-tertiary text-xs">
            1 reply
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <MessageRow name="You" time="now · draft">
        <Draft s={s} className="min-h-16 px-0 py-1" />
      </MessageRow>
      <ComposerFooter>
        <AlsoSend s={s} />
        <Button size="sm" variant="primary">
          {s.send}
        </Button>
      </ComposerFooter>
    </ComposerCard>
  );
}

function NativeEmail({ s }: { s: Scenario }) {
  const line = "flex items-center gap-2 border-b px-3 py-2 text-sm";
  return (
    <ComposerCard className="w-full max-w-xl overflow-hidden">
      <div className={line}>
        <span className="w-14 text-foreground-tertiary">From</span>
        Acme Support &lt;support@acme.app&gt;
      </div>
      <div className={line}>
        <span className="w-14 text-foreground-tertiary">To</span>
        {s.person}
        <span className="text-foreground-tertiary">&lt;{s.space}&gt;</span>
      </div>
      <div className={line}>
        <span className="w-14 text-foreground-tertiary">Subject</span>
        <Subject s={s} className="font-medium" />
      </div>
      <Draft s={s} />
      {s.parent && (
        <p className="mx-3 mb-2 border-l-2 pl-2.5 text-foreground-tertiary text-xs">
          On {s.parent.time}, {s.parent.author} wrote: {s.parent.text}
        </p>
      )}
      <ComposerFooter>
        <Button size="sm" variant="primary">
          {s.send}
        </Button>
      </ComposerFooter>
    </ComposerCard>
  );
}

function NativeIssue({ s }: { s: Scenario }) {
  return (
    <div className="flex w-full max-w-xl flex-col gap-2">
      <div className="flex items-center gap-2 text-sm">
        <ComposerChannelIcon channel={s.channel} className="size-3.5" />
        <span className="text-foreground-tertiary">{s.space}</span>
        <ChevronRight className="size-3 text-foreground-tertiary" />
        <span className="truncate font-medium">{s.item}</span>
      </div>
      <ComposerCard className="overflow-hidden">
        {s.channel === "github" && (
          <div className="flex gap-3 border-b px-3 text-xs">
            <span className="-mb-px border-foreground-primary border-b-2 py-2 font-medium">
              Write
            </span>
            <span className="py-2 text-foreground-tertiary">Preview</span>
          </div>
        )}
        <Draft s={s} />
        <ComposerFooter>
          <span className="mr-auto pl-1 text-foreground-tertiary text-xs">
            Mentions @{firstName(s.person).toLowerCase()}
          </span>
          <Button size="sm" variant="primary">
            {s.send}
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </div>
  );
}

function NativeVariant({ s }: { s: Scenario }) {
  if (s.channel === "email") {
    return <NativeEmail s={s} />;
  }
  if (s.channel === "github" || s.channel === "linear") {
    return <NativeIssue s={s} />;
  }
  return <NativeChat s={s} />;
}

// ---------------------------------------------------------------------------
// D. Breadcrumb trail
// ---------------------------------------------------------------------------

function trail(s: Scenario): string[] {
  switch (s.kind) {
    case "email-new":
    case "email-reply": {
      return [s.space];
    }
    case "slack-thread": {
      return ["Acme", s.space, `${firstName(s.person)}'s thread`];
    }
    case "slack-channel": {
      return ["Acme", s.space];
    }
    case "github": {
      return [s.space, "Pull requests", s.item ?? ""];
    }
    case "linear": {
      return [s.space, s.item ?? ""];
    }
    default: {
      return ["Acme", "Direct messages", s.person];
    }
  }
}

function Crumb({ children, last }: { children: ReactNode; last?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "max-w-56 truncate rounded px-1 py-0.5 hover:bg-background-tertiary",
        last ? "text-foreground-primary" : "text-foreground-tertiary"
      )}
    >
      {children}
    </button>
  );
}

function TrailVariant({ s }: { s: Scenario }) {
  const crumbs = trail(s);
  return (
    <ComposerCard className="w-full max-w-xl">
      <ComposerHeader className="gap-0.5 border-b pb-2 text-xs">
        <ComposerChannelIcon channel={s.channel} className="mr-1" />
        {crumbs.map((c, i) => (
          <span key={c} className="flex min-w-0 items-center gap-0.5">
            {i > 0 && (
              <ChevronRight className="size-3 shrink-0 text-foreground-tertiary" />
            )}
            <Crumb last={i === crumbs.length - 1 && !s.subject}>{c}</Crumb>
          </span>
        ))}
        {s.subject && (
          <span className="flex min-w-0 flex-1 items-center gap-0.5">
            <ChevronRight className="size-3 shrink-0 text-foreground-tertiary" />
            <Subject
              s={s}
              className="field-sizing-content px-1 text-foreground-primary text-xs"
            />
          </span>
        )}
      </ComposerHeader>
      <Draft s={s} />
      <ComposerFooter>
        <AlsoSend s={s} />
        <span className="mr-1 text-foreground-tertiary text-xs">⌘↵</span>
        <Button size="sm" variant="primary">
          {s.send}
        </Button>
      </ComposerFooter>
    </ComposerCard>
  );
}

// ---------------------------------------------------------------------------
// E. Quiet top: the destination lives on the send button
// ---------------------------------------------------------------------------

function SendSplit({ s }: { s: Scenario }) {
  return (
    <div className="flex gap-px">
      <Button size="sm" variant="primary" className="rounded-r-none">
        <ComposerChannelIcon channel={s.channel} className="text-current" />
        {s.kind === "slack-channel"
          ? s.send
          : `${s.send} to ${firstName(s.person)}`}
      </Button>
      <Button
        size="icon-sm"
        variant="primary"
        className="rounded-l-none"
        aria-label="Send somewhere else"
      >
        <ChevronDown />
      </Button>
    </div>
  );
}

function QuietVariant({ s }: { s: Scenario }) {
  return (
    <ComposerCard className="w-full max-w-xl">
      {s.subject && (
        <ComposerField className="pt-3">
          <Subject s={s} className="font-semibold text-base" />
        </ComposerField>
      )}
      <Draft s={s} />
      <ComposerFooter>
        <span className="mr-auto flex min-w-0 items-center gap-1 pl-1 text-foreground-tertiary text-xs">
          {s.parent && s.kind === "slack-thread" && (
            <>
              <CornerDownRight className="size-3 shrink-0" />
              <span className="truncate">
                {s.space} · "{s.parent.text}"
              </span>
            </>
          )}
          {s.kind === "slack-channel" && <span>Everyone in {s.space}</span>}
          {s.channel === "email" && <span>{s.space}</span>}
          {(s.channel === "github" || s.channel === "linear") && (
            <span className="truncate">{s.item}</span>
          )}
        </span>
        <SendSplit s={s} />
      </ComposerFooter>
    </ComposerCard>
  );
}

// ---------------------------------------------------------------------------
// F. Destination tabs
// ---------------------------------------------------------------------------

function TabsVariant({ s }: { s: Scenario }) {
  const tabs = [{ channel: s.channel, place: s.place }, ...s.alternatives];
  const [active, setActive] = useState(0);
  return (
    <div className="flex w-full max-w-xl flex-col">
      <div className="flex items-end gap-1 pl-2">
        <span className="mr-1 flex items-center gap-1.5 pb-1.5 text-foreground-secondary text-xs">
          <ComposerAvatar name={s.person} />
          {firstName(s.person)}
        </span>
        {tabs.map((t, i) => (
          <button
            key={`${t.channel}-${t.place}`}
            type="button"
            onClick={() => setActive(i)}
            className={cn(
              "relative -mb-px flex h-7 items-center gap-1.5 rounded-t-md border border-transparent px-2.5 text-xs",
              i === active
                ? "z-10 border-border border-b-background-secondary bg-background-secondary text-foreground-primary"
                : "text-foreground-tertiary hover:text-foreground-secondary"
            )}
          >
            <ComposerChannelIcon channel={t.channel} />
            {t.place}
          </button>
        ))}
      </div>
      <ComposerCard className={cn(active === 0 && "rounded-tl-md")}>
        {active === 0 ? (
          <>
            {s.subject && (
              <ComposerField>
                <ComposerLabel>Subject</ComposerLabel>
                <Subject s={s} />
              </ComposerField>
            )}
            {s.parent && s.kind === "slack-thread" && (
              <Quote parent={s.parent} />
            )}
            <Draft s={s} />
          </>
        ) : (
          <div className="flex min-h-24 items-center justify-center px-3 py-6 text-center text-foreground-tertiary text-sm">
            No draft for {tabs[active]?.place} yet. Ask the Agent to draft one,
            or start writing.
          </div>
        )}
        <ComposerFooter>
          <AlsoSend s={s} />
          <Button size="sm" variant="primary">
            {active === 0 ? s.send : "Draft with Agent"}
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A + B. Colored chrome with a sentence in the band
// ---------------------------------------------------------------------------

/** Now the block's ComposerSentencePart. */
function ChromeToken({
  hint,
  children,
}: {
  hint: string;
  children: ReactNode;
}) {
  return <ComposerSentencePart hint={hint}>{children}</ComposerSentencePart>;
}

/** The sentence without the platform name: the color and icon say it. */
function chromeSentence(s: Scenario) {
  const who = (
    <ChromeToken hint="Change who it goes to">
      {firstName(s.person)}
    </ChromeToken>
  );
  switch (s.kind) {
    case "email-new": {
      return (
        <>
          Email {who} at{" "}
          <ChromeToken hint="Change email address">{s.space}</ChromeToken>
        </>
      );
    }
    case "email-reply": {
      return (
        <>
          Reply to {who} in{" "}
          <ChromeToken hint="Reply in another email thread, or start a new one">
            the email thread
          </ChromeToken>
        </>
      );
    }
    case "slack-thread": {
      return (
        <>
          Reply to {who} in{" "}
          <ChromeToken hint="Reply in another thread, or post in the channel">
            the thread
          </ChromeToken>{" "}
          · <ChromeToken hint="Change channel">{s.space}</ChromeToken>
        </>
      );
    }
    case "slack-channel": {
      return (
        <>
          Post in <ChromeToken hint="Change channel">{s.space}</ChromeToken>
        </>
      );
    }
    case "github":
    case "linear": {
      return (
        <>
          Comment on{" "}
          <ChromeToken hint="Comment somewhere else">{s.place}</ChromeToken> for{" "}
          {who}
        </>
      );
    }
    default: {
      return <>Message {who} directly</>;
    }
  }
}

/**
 * LOCKED: the chosen direction for the composer. Change it only when asked;
 * the other variants stay on the page for reference.
 */
export function ChromeSentenceVariant({ s }: { s: Scenario }) {
  // Built from the block: Composer sets the platform color (and the
  // primary button's), ComposerBand + ComposerSentence say where.
  return (
    <Composer channel={s.channel} className="w-full max-w-xl">
      <ComposerBand>
        <ComposerChannelIcon channel={s.channel} />
        <ComposerSentence>{chromeSentence(s)}</ComposerSentence>
      </ComposerBand>
      <ComposerCard>
        {s.subject && (
          <ComposerField className="border-b pb-2.5">
            <Subject s={s} className="font-medium" />
          </ComposerField>
        )}
        {s.parent && s.kind === "slack-thread" && <Quote parent={s.parent} />}
        <Draft s={s} />
        <ComposerFooter>
          <AlsoSend s={s} />
          <Button size="sm" variant="primary">
            {s.send}
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </Composer>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

interface Variant {
  id: string;
  title: string;
  idea: string;
  shows: string;
  omits: string;
  tradeoff: string;
  /** The chosen direction: shown first, changed only on request. */
  locked?: boolean;
  Component: (props: { s: Scenario }) => ReactNode;
}

const VARIANTS: Variant[] = [
  {
    Component: ChromeSentenceVariant,
    id: "chrome-sentence",
    locked: true,
    idea: "A's colored frame with B's sentence in the band: “Reply to Lena in the thread · #acme-support”. Everything is muted; a part you can change lights up on hover and its tooltip says what it changes.",
    omits:
      "The platform name (the color and icon say it), the To label, the Change button, and any marker on the clickable parts until you hover.",
    shows:
      "The platform at a glance, the action as a verb, and each part you can change.",
    title: "A + B. Chrome with a sentence · Locked",
    tradeoff:
      "Still colored, though toned down to one strength across platforms. Long channel names can wrap the band.",
  },
  {
    Component: ChromeVariant,
    id: "chrome",
    idea: "The frame takes the platform's color, so you can tell where it goes before you read anything. The send button matches.",
    omits:
      "The To label and the person's avatar. The band names the place, and the person only where the place is theirs (email, DM, their thread).",
    shows:
      "Platform by color, the place in the band, subject as the first line of the card.",
    title: "A. Colored chrome",
    tradeoff:
      "Loud. Five platform colors next to the brand blue can make the feed look busy. Works best if only the draft in front is colored.",
  },
  {
    Component: SentenceVariant,
    id: "sentence",
    idea: "The header is a sentence: “Reply to Lena in the thread in #acme-support”. Each noun can be clicked to change it.",
    omits:
      "Pills, labels and the full quote. The parent message is one muted line.",
    shows:
      "The verb (reply, post, email, comment), which is what changes most between destinations.",
    title: "B. Sentence",
    tradeoff:
      "Reads well, scans slowly. Sentences have to be written per destination, and long channel names wrap.",
  },
  {
    Component: NativeVariant,
    id: "native",
    idea: "The draft is dressed like the place it lands: an email envelope, a Slack thread with your message under hers, a PR comment box.",
    omits:
      "Our own vocabulary (To, destination pills). The shape of the platform says it.",
    shows:
      "Exactly what the person will see, including the parent message in full for a thread.",
    title: "C. As it will land",
    tradeoff:
      "Most honest, most code: one layout per platform. Taller than the others, so it fits the expanded card, not the feed.",
  },
  {
    Component: TrailVariant,
    id: "trail",
    idea: "A path from the workspace down to the exact spot: Acme › #acme-support › Lena's thread. Click a level to go up (thread → channel).",
    omits:
      "The person, except where the place is the person (email, DM). The quote, since the trail names the thread.",
    shows:
      "How deep the reply goes. Going from thread to channel is one click up, which matches how people think about it.",
    title: "D. Breadcrumb trail",
    tradeoff:
      "Precise but dry. Email has a short trail, so the subject joins it as the last crumb.",
  },
  {
    Component: QuietVariant,
    id: "quiet",
    idea: "No header at all. The writing gets the top, and the destination sits on the send button: “Reply in thread to Lena ▾”.",
    omits:
      "Everything above the draft. The subject becomes the first line, like a note title.",
    shows:
      "Where it goes at the moment it matters, when you press send. A muted line next to it says the exact spot.",
    title: "E. Quiet top",
    tradeoff:
      "Calmest, and the easiest to get wrong: you read the draft before you know where it goes. Fine when the Agent's choice is usually right.",
  },
  {
    Component: TabsVariant,
    id: "tabs",
    idea: "Each place the person can be reached is a tab. The one the Agent picked is open; the others are one click away.",
    omits: "The contact menu. Alternatives are visible instead of hidden.",
    shows:
      "That there is a choice, and what it is, without opening anything. Each tab could hold its own draft.",
    title: "F. Destination tabs",
    tradeoff:
      "Implies one draft per place. That's a real product choice (does switching to email rewrite the draft?) and needs deciding first.",
  },
];

function RouteComponent() {
  const [scenarioId, setScenarioId] = useState<Kind>("slack-thread");
  const s = SCENARIOS.find((x) => x.kind === scenarioId) ?? SCENARIOS[0];
  if (!s) {
    return null;
  }
  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="font-medium text-lg">Composer explorations</h1>
        <p className="text-foreground-secondary text-sm">
          Seven ways to show where a draft goes. A + B won and is now the
          Composer block; the rest stay here as the record of what was
          rejected. Pick a scenario and every variant redraws for it.
        </p>
      </header>
      <div className="sticky top-0 z-20 -mx-2 flex flex-wrap gap-1 bg-background-primary px-2 py-2">
        {SCENARIOS.map((x) => (
          <Button
            key={x.kind}
            size="sm"
            variant={x.kind === s.kind ? "secondary" : "ghost"}
            onClick={() => setScenarioId(x.kind)}
          >
            <ComposerChannelIcon channel={x.channel} />
            {x.label}
          </Button>
        ))}
      </div>
      {VARIANTS.map((v) => (
        <DocSection key={v.id} title={v.title} description={v.idea}>
          <div
            className={cn(
              "flex flex-col overflow-hidden rounded-md border",
              v.locked && "border-foreground-tertiary"
            )}
          >
            <div className="flex justify-center border-dashed border-b p-6">
              <v.Component key={`${v.id}-${s.kind}`} s={s} />
            </div>
            <dl className="grid gap-x-4 gap-y-1.5 p-4 text-xs sm:grid-cols-[5rem_1fr]">
              <dt className="text-foreground-tertiary">Shows</dt>
              <dd className="text-foreground-secondary">{v.shows}</dd>
              <dt className="text-foreground-tertiary">Leaves out</dt>
              <dd className="text-foreground-secondary">{v.omits}</dd>
              <dt className="text-foreground-tertiary">Trade-off</dt>
              <dd className="text-foreground-secondary">{v.tradeoff}</dd>
            </dl>
          </div>
        </DocSection>
      ))}
    </div>
  );
}
