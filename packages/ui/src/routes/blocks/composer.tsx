import { createFileRoute } from "@tanstack/react-router";
import {
  Composer,
  ComposerAvatar,
  ComposerBand,
  ComposerBody,
  ComposerCard,
  ComposerChannelIcon,
  ComposerContactGroup,
  ComposerContactGroupLabel,
  ComposerContactMenu,
  ComposerContactMenuContent,
  ComposerContactMenuSeparator,
  ComposerContactMenuTrigger,
  ComposerContactOption,
  ComposerContactOptions,
  ComposerField,
  ComposerFieldInput,
  ComposerFooter,
  ComposerInput,
  ComposerQuote,
  ComposerQuoteHeader,
  ComposerQuoteText,
  ComposerSentence,
  ComposerSentencePart,
} from "@workspace/ui/components/blocks/composer";
import type { ComposerChannel } from "@workspace/ui/components/blocks/composer";
import { Editor } from "@workspace/ui/components/blocks/tiptap";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { parse } from "@workspace/utils/md-tiptap";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import {
  Anatomy,
  Demo,
  DocPage,
  DocSection,
  PropsTable,
} from "../-components/doc-kit";
import type { ComponentMeta } from "../-components/doc-kit";

export const meta: ComponentMeta = {
  description:
    "One draft and where it goes. The frame takes the color of the platform it goes to, and its band says where in a sentence (“Reply to Lena in the thread · #acme-support”); the words you can change open the contact menu. The block draws state; the caller owns it.",
  import:
    'import { Composer, ComposerBand, ComposerSentence, ComposerSentencePart, ComposerCard, ComposerBody, ComposerInput, ComposerFooter } from "@workspace/ui/components/blocks/composer";',
  name: "Composer",
  status: "beta",
  whenNotToUse: [
    "Use EditorInput alone when the destination is fixed and obvious, like the reply box at the bottom of a thread.",
    "Don't put recipient data or send logic in the block. Keep it in the feature and compose the parts.",
    "Several drafts at once (one per person): the parent switches between them and renders one Composer for the draft in front.",
  ],
  whenToUse: [
    "A draft whose destination is a choice: reply in the thread, post in the channel, DM, email, or comment on a PR or issue.",
    "Anywhere the Agent hands over a draft for review before it goes out.",
  ],
  related: ["Editor", "Menu", "Tooltip", "Button", "Surface Frame"],
};

export const Route = createFileRoute(
  "/blocks/composer" as unknown as "/blocks/composer"
)({
  component: RouteComponent,
});

// ---------------------------------------------------------------------------
// Mock contacts: a person on a channel
// ---------------------------------------------------------------------------

interface Contact {
  id: string;
  person: string;
  channel: ComposerChannel;
  /** On the pill. */
  short: string;
  /** In the menu. */
  detail: string;
}

const CONTACTS: Contact[] = [
  {
    channel: "slack",
    detail: "Reply in #1851 · #lumen-support on Slack",
    id: "priya:thread",
    person: "Priya Nair",
    short: "#1851 on Slack",
  },
  {
    channel: "email",
    detail: "New email to priya@lumenhealth.com",
    id: "priya:email",
    person: "Priya Nair",
    short: "Email",
  },
  {
    channel: "slack",
    detail: "Reply in her thread in #acme-support",
    id: "lena:thread",
    person: "Lena Ortiz",
    short: "Thread in #acme-support",
  },
  {
    channel: "slack",
    detail: "Post in #acme-support",
    id: "lena:channel",
    person: "Lena Ortiz",
    short: "#acme-support",
  },
  {
    channel: "email",
    detail: "New email to lena@acme.com",
    id: "lena:email",
    person: "Lena Ortiz",
    short: "Email",
  },
  {
    channel: "discord",
    detail: "Reply in #1841 · #help on Discord",
    id: "ivy:thread",
    person: "Ivy Chen",
    short: "#1841 on Discord",
  },
  {
    channel: "email",
    detail: "New email to ivy@globex.com",
    id: "ivy:email",
    person: "Ivy Chen",
    short: "Email",
  },
  {
    channel: "slack",
    detail: "Direct message on Slack",
    id: "maya:dm",
    person: "Maya Brooks",
    short: "Slack DM",
  },
  {
    channel: "linear",
    detail: "Comment on ENG-377 in Linear",
    id: "maya:eng-377",
    person: "Maya Brooks",
    short: "ENG-377",
  },
  {
    channel: "github",
    detail: "Comment on PR #874 on GitHub",
    id: "ana:pr-874",
    person: "Ana Silva",
    short: "PR #874",
  },
];

const contact = (id: string) => {
  const c = CONTACTS.find((x) => x.id === id);
  if (!c) {
    throw new Error(`No mock contact ${id}`);
  }
  return c;
};

/** Every contact, grouped by person, `first`'s person on top. */
function groupsFor(first: Contact) {
  const people = [
    first.person,
    ...new Set(CONTACTS.map((c) => c.person).filter((p) => p !== first.person)),
  ];
  return people.map((person) => ({
    contacts: CONTACTS.filter((c) => c.person === person),
    person,
  }));
}

const DRAFT =
  "Thanks for the patience. The fix for the duplicate invoices shipped this morning, and your March invoices have been re-issued.";

// ---------------------------------------------------------------------------
// Sentence: the band's words, each opening the contact menu
// ---------------------------------------------------------------------------

function SentencePartMenu({
  value,
  onChange,
  hint,
  children,
}: {
  value: Contact;
  onChange: (c: Contact) => void;
  hint: string;
  children: ReactNode;
}) {
  return (
    <ComposerContactMenu>
      <ComposerSentencePart hint={hint} render={<ComposerContactMenuTrigger />}>
        {children}
      </ComposerSentencePart>
      <ComposerContactMenuContent>
        <ComposerContactOptions
          value={value.id}
          onValueChange={(id: string) => onChange(contact(id))}
        >
          {groupsFor(value).map((g, gi) => (
            <ComposerContactGroup key={g.person}>
              {gi > 0 && <ComposerContactMenuSeparator />}
              <ComposerContactGroupLabel>
                <ComposerAvatar name={g.person} />
                {g.person}
              </ComposerContactGroupLabel>
              {g.contacts.map((c) => (
                <ComposerContactOption key={c.id} value={c.id}>
                  <ComposerChannelIcon channel={c.channel} />
                  <span>{c.detail}</span>
                </ComposerContactOption>
              ))}
            </ComposerContactGroup>
          ))}
        </ComposerContactOptions>
      </ComposerContactMenuContent>
    </ComposerContactMenu>
  );
}

/** Where a mock contact goes, as the band's sentence. */
function ChromeSentence({
  value,
  onChange,
}: {
  value: Contact;
  onChange: (c: Contact) => void;
}) {
  const part = (hint: string, text: string) => (
    <SentencePartMenu value={value} onChange={onChange} hint={hint}>
      {text}
    </SentencePartMenu>
  );
  const who = part("Change who it goes to", value.person.split(" ")[0] ?? "");
  const where = (text: string) => part("Change where it goes", text);
  if (value.channel === "email") {
    return (
      <>
        Email {who} at {where(value.detail.replace("New email to ", ""))}
      </>
    );
  }
  if (value.id.endsWith(":channel")) {
    return <>Post in {where(value.short)}</>;
  }
  if (value.id.endsWith(":dm")) {
    return <>Message {who} directly</>;
  }
  if (value.channel === "github" || value.channel === "linear") {
    return (
      <>
        Comment on {where(value.short)} for {who}
      </>
    );
  }
  const place = value.detail.match(/#[a-z-]+(?= on| ?$)/)?.[0];
  return (
    <>
      Reply to {who} in {where("the thread")}
      {place && <> · {where(place)}</>}
    </>
  );
}

function Quote() {
  return (
    <ComposerQuote>
      <ComposerQuoteHeader>
        <ComposerAvatar name="Lena Ortiz" />
        Lena Ortiz
        <time>Mon 9:42 AM</time>
      </ComposerQuoteHeader>
      <ComposerQuoteText>
        CSV exports over 10k rows time out after 30s and the download stalls at
        99%. This blocks our month-end reporting. Any update?
      </ComposerQuoteText>
    </ComposerQuote>
  );
}

/** A Composer for one mock contact, with its sentence and menu. */
function ContactComposer({
  initial,
  children,
  send,
}: {
  initial: string;
  children?: (value: Contact) => ReactNode;
  send: (value: Contact) => string;
}) {
  const [value, setValue] = useState(() => contact(initial));
  return (
    <Composer channel={value.channel} className="w-full max-w-xl">
      <ComposerBand>
        <ComposerChannelIcon channel={value.channel} />
        <ComposerSentence>
          <ChromeSentence value={value} onChange={setValue} />
        </ComposerSentence>
      </ComposerBand>
      <ComposerCard>
        {children?.(value)}
        <ComposerBody>
          <Editor key={value.id} initialValue={parse(DRAFT)}>
            <ComposerInput />
          </Editor>
        </ComposerBody>
        <ComposerFooter>
          <Button size="sm" variant="primary">
            {send(value)}
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </Composer>
  );
}

// ---------------------------------------------------------------------------
// Demos
// ---------------------------------------------------------------------------

function OverviewDemo() {
  return (
    <ContactComposer
      initial="lena:thread"
      send={(v) => (v.id === "lena:thread" ? "Reply in thread" : "Send")}
    >
      {(v) => (
        <>
          {v.channel === "email" && (
            <ComposerField className="border-b pb-2.5">
              <ComposerFieldInput
                aria-label="Subject"
                defaultValue="Your CSV exports are fixed"
                className="font-medium"
              />
            </ComposerField>
          )}
          {v.id === "lena:thread" && <Quote />}
        </>
      )}
    </ContactComposer>
  );
}

const OVERVIEW_CODE = `<Composer channel="slack">
  <ComposerBand>
    <ComposerChannelIcon channel="slack" />
    <ComposerSentence>
      Reply to{" "}
      <ComposerContactMenu>
        <ComposerSentencePart
          hint="Change who it goes to"
          render={<ComposerContactMenuTrigger />}
        >
          Lena
        </ComposerSentencePart>
        <ComposerContactMenuContent>…</ComposerContactMenuContent>
      </ComposerContactMenu>{" "}
      in <ComposerSentencePart hint="Change where it goes">the thread</ComposerSentencePart>
      {" · "}
      <ComposerSentencePart hint="Change where it goes">#acme-support</ComposerSentencePart>
    </ComposerSentence>
  </ComposerBand>
  <ComposerCard>
    <ComposerQuote>…</ComposerQuote>
    <ComposerBody>
      <Editor initialValue={draft}>
        <ComposerInput />
      </Editor>
    </ComposerBody>
    <ComposerFooter>
      {/* Primary buttons take the platform color from the Composer. */}
      <Button size="sm" variant="primary">Reply in thread</Button>
    </ComposerFooter>
  </ComposerCard>
</Composer>`;

/** A static composer: just the frame, band and a short draft. */
function Mini({
  channel,
  children,
  send,
}: {
  channel: ComposerChannel;
  children: ReactNode;
  send: string;
}) {
  return (
    <Composer channel={channel} className="w-full">
      <ComposerBand>
        <ComposerChannelIcon channel={channel} />
        <ComposerSentence>{children}</ComposerSentence>
      </ComposerBand>
      <ComposerCard>
        <ComposerBody>
          <Editor initialValue={parse("Thanks, the fix shipped this morning.")}>
            <ComposerInput className="min-h-12" />
          </Editor>
        </ComposerBody>
        <ComposerFooter>
          <Button size="sm" variant="primary">
            {send}
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </Composer>
  );
}

function PlatformsDemo() {
  const part = (hint: string, text: string) => (
    <ComposerSentencePart hint={hint}>{text}</ComposerSentencePart>
  );
  const who = (name: string) => part("Change who it goes to", name);
  const where = (text: string) => part("Change where it goes", text);
  return (
    <div className="grid w-full gap-4 sm:grid-cols-2">
      <Mini channel="slack" send="Reply in thread">
        Reply to {who("Lena")} in {where("the thread")} ·{" "}
        {where("#acme-support")}
      </Mini>
      <Mini channel="discord" send="Reply in thread">
        Reply to {who("Ivy")} in {where("the thread")} · {where("#help")}
      </Mini>
      <Mini channel="email" send="Send email">
        Email {who("Priya")} at {where("priya@lumenhealth.com")}
      </Mini>
      <Mini channel="github" send="Comment">
        Comment on {where("PR #874")} for {who("Ana")}
      </Mini>
      <Mini channel="linear" send="Comment">
        Comment on {where("ENG-377")} for {who("Maya")}
      </Mini>
      <Mini channel="slack" send="Send">
        Message {who("Maya")} directly
      </Mini>
    </div>
  );
}

const PLATFORMS_CODE = `<Composer channel="github">
  <ComposerBand>
    <ComposerChannelIcon channel="github" />
    <ComposerSentence>
      Comment on <ComposerSentencePart hint="Change where it goes">PR #874</ComposerSentencePart>{" "}
      for <ComposerSentencePart hint="Change who it goes to">Ana</ComposerSentencePart>
    </ComposerSentence>
  </ComposerBand>
  <ComposerCard>…</ComposerCard>
</Composer>`;

function NewEmailDemo() {
  return (
    <ContactComposer initial="lena:email" send={() => "Send email"}>
      {() => (
        <ComposerField className="border-b pb-2.5">
          <ComposerFieldInput
            aria-label="Subject"
            defaultValue="Your CSV exports are fixed"
            className="font-medium"
          />
        </ComposerField>
      )}
    </ContactComposer>
  );
}

const NEW_EMAIL_CODE = `<Composer channel="email">
  <ComposerBand>…Email Lena at lena@acme.com</ComposerBand>
  <ComposerCard>
    <ComposerField className="border-b pb-2.5">
      <ComposerFieldInput
        aria-label="Subject"
        defaultValue="Your CSV exports are fixed"
        className="font-medium"
      />
    </ComposerField>
    <ComposerBody>…</ComposerBody>
    <ComposerFooter>
      <Button size="sm" variant="primary">Send email</Button>
    </ComposerFooter>
  </ComposerCard>
</Composer>`;

function EmailReplyDemo() {
  return (
    <Composer channel="email" className="w-full max-w-xl">
      <ComposerBand>
        <ComposerChannelIcon channel="email" />
        <ComposerSentence>
          Reply to{" "}
          <ComposerSentencePart hint="Change who it goes to">
            Priya
          </ComposerSentencePart>{" "}
          in{" "}
          <ComposerSentencePart hint="Change where it goes">
            the email thread
          </ComposerSentencePart>
        </ComposerSentence>
      </ComposerBand>
      <ComposerCard>
        <ComposerField className="border-b pb-2.5">
          <span className="truncate text-foreground-secondary">
            Re: Duplicate invoices for March
          </span>
        </ComposerField>
        <ComposerBody>
          <Editor initialValue={parse(DRAFT)}>
            <ComposerInput />
          </Editor>
        </ComposerBody>
        <ComposerFooter>
          <Button size="sm" variant="primary">
            Send reply
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </Composer>
  );
}

const EMAIL_REPLY_CODE = `<ComposerField className="border-b pb-2.5">
  <span className="truncate text-foreground-secondary">
    Re: Duplicate invoices for March
  </span>
</ComposerField>`;

function SlackDemo() {
  const id = useId();
  return <SlackThreadOrChannel id={id} />;
}

function SlackThreadOrChannel({ id }: { id: string }) {
  const [value, setValue] = useState(() => contact("lena:thread"));
  const inThread = value.id === "lena:thread";
  return (
    <Composer channel={value.channel} className="w-full max-w-xl">
      <ComposerBand>
        <ComposerChannelIcon channel={value.channel} />
        <ComposerSentence>
          <ChromeSentence value={value} onChange={setValue} />
        </ComposerSentence>
      </ComposerBand>
      <ComposerCard>
        {inThread && <Quote />}
        <ComposerBody>
          <Editor key={value.id} initialValue={parse(`Hi Lena,\n\n${DRAFT}`)}>
            <ComposerInput />
          </Editor>
        </ComposerBody>
        <ComposerFooter>
          {inThread && (
            <label
              htmlFor={id}
              className="mr-auto flex items-center gap-1.5 pl-1 text-foreground-secondary text-xs"
            >
              <Checkbox id={id} />
              Also send to #acme-support
            </label>
          )}
          <Button size="sm" variant="primary">
            {inThread ? "Reply in thread" : "Post"}
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </Composer>
  );
}

const SLACK_CODE = `<ComposerCard>
  {inThread && (
    <ComposerQuote>
      <ComposerQuoteHeader>
        <ComposerAvatar name="Lena Ortiz" />
        Lena Ortiz
        <time>Mon 9:42 AM</time>
      </ComposerQuoteHeader>
      <ComposerQuoteText>CSV exports over 10k rows time out…</ComposerQuoteText>
    </ComposerQuote>
  )}
  <ComposerBody>…</ComposerBody>
  <ComposerFooter>
    {inThread && (
      <label htmlFor={id} className="mr-auto flex items-center gap-1.5 pl-1 text-foreground-secondary text-xs">
        <Checkbox id={id} />
        Also send to #acme-support
      </label>
    )}
    <Button size="sm" variant="primary">
      {inThread ? "Reply in thread" : "Post"}
    </Button>
  </ComposerFooter>
</ComposerCard>`;

function NoDraftDemo() {
  return (
    <Composer channel="slack" className="w-full max-w-xl">
      <ComposerBand>
        <ComposerChannelIcon channel="slack" />
        <ComposerSentence>
          Message{" "}
          <ComposerSentencePart hint="Change who it goes to">
            Maya
          </ComposerSentencePart>{" "}
          directly
        </ComposerSentence>
      </ComposerBand>
      <ComposerCard>
        <ComposerBody>
          <Editor>
            <ComposerInput placeholder="The Agent couldn't tell what's blocking ENG-377. Write your nudge…" />
          </Editor>
        </ComposerBody>
        <ComposerFooter>
          <Button size="sm" variant="secondary">
            Hand back to Agent
          </Button>
          <Button size="sm" variant="primary">
            Nudge Maya
          </Button>
        </ComposerFooter>
      </ComposerCard>
    </Composer>
  );
}

const NO_DRAFT_CODE = `<ComposerBody>
  <Editor>
    <ComposerInput placeholder="The Agent couldn't tell what's blocking ENG-377. Write your nudge…" />
  </Editor>
</ComposerBody>`;

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function RouteComponent() {
  return (
    <DocPage meta={meta}>
      <DocSection
        title="Overview"
        description="The frame is the platform's color, toned to one strength across platforms, and primary buttons inside take it. The band says where in a sentence. The words you can change look like the rest until hovered, then a tooltip says what they change; here they open the contact menu. Pick Lena's email to see the color and subject follow."
      >
        <Demo code={OVERVIEW_CODE}>
          <OverviewDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="Platforms"
        description="The sentence leaves the platform's name to the color and icon, and leads with the verb, because that's what changes between destinations: reply, post, email, comment, message."
      >
        <Demo code={PLATFORMS_CODE}>
          <PlatformsDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="Email"
        description="A new email needs a subject: the Agent drafts it, a ComposerField at the top of the card holds it, and it stays editable. A reply in an email thread keeps the thread's subject, read-only."
      >
        <Demo code={NEW_EMAIL_CODE}>
          <NewEmailDemo />
        </Demo>
        <Demo code={EMAIL_REPLY_CODE}>
          <EmailReplyDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="Slack: thread or channel"
        description="A thread reply quotes the message it answers and offers Slack's “Also send to #channel”. Pick “Post in #acme-support” from the menu: the quote and checkbox go, and the button says Post."
      >
        <Demo code={SLACK_CODE}>
          <SlackDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="No draft"
        description="The Agent had nothing to send. The placeholder says why and asks you to write. The footer holds whatever moves the feature allows."
      >
        <Demo code={NO_DRAFT_CODE}>
          <NoDraftDemo />
        </Demo>
      </DocSection>

      <DocSection title="API">
        <PropsTable
          rows={[
            {
              description:
                "The platform the draft goes to. Colors the frame and sets the brand color inside it, so primary buttons match.",
              name: "Composer.channel",
              type: '"slack" | "discord" | "github" | "linear" | "email" | "thread"',
            },
            {
              description:
                "What clicking the word changes, shown in a tooltip after 600ms.",
              name: "ComposerSentencePart.hint",
              type: "ReactNode",
            },
            {
              default: '<button type="button">',
              description:
                "Swap the element; pass <ComposerContactMenuTrigger /> to open the contact menu.",
              name: "ComposerSentencePart.render",
              type: "ReactElement | (props) => ReactElement",
            },
            {
              description: "Which icon to draw.",
              name: "ComposerChannelIcon.channel",
              type: '"slack" | "discord" | "github" | "linear" | "email" | "thread"',
            },
            {
              default: "false",
              description:
                "The editor keeps the draft after Mod-Enter; the caller decides what sending does.",
              name: "ComposerInput.clearOnSubmit",
              type: "boolean",
            },
            {
              description:
                "A frameless text input for ComposerField, e.g. the subject.",
              name: "ComposerFieldInput",
              type: 'React.ComponentProps<"input">',
            },
            {
              default: "true",
              description: "Close the menu when a contact is picked.",
              name: "ComposerContactOption.closeOnClick",
              type: "boolean",
            },
          ]}
        />
      </DocSection>

      <DocSection title="Anatomy">
        <Anatomy
          code={`<Composer channel>
  <ComposerBand>
    <ComposerChannelIcon />
    <ComposerSentence>
      <ComposerContactMenu>
        <ComposerSentencePart hint render={<ComposerContactMenuTrigger />} />
        <ComposerContactMenuContent>
          <ComposerContactOptions>
            <ComposerContactGroup>
              <ComposerContactGroupLabel />
              <ComposerContactOption />
            </ComposerContactGroup>
          </ComposerContactOptions>
        </ComposerContactMenuContent>
      </ComposerContactMenu>
    </ComposerSentence>
  </ComposerBand>
  <ComposerCard>
    <ComposerField>
      <ComposerLabel />
      <ComposerFieldInput />
    </ComposerField>
    <ComposerQuote>
      <ComposerQuoteHeader />
      <ComposerQuoteText />
    </ComposerQuote>
    <ComposerBody>
      <Editor>
        <ComposerInput />
      </Editor>
    </ComposerBody>
    <ComposerFooter />
  </ComposerCard>
</Composer>`}
        />
      </DocSection>
    </DocPage>
  );
}
