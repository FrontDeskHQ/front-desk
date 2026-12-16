import { createFileRoute } from "@tanstack/react-router";
import {
  Composer,
  ComposerAvatar,
  ComposerBody,
  ComposerChannelIcon,
  ComposerContactGroup,
  ComposerContactGroupLabel,
  ComposerContactMenu,
  ComposerContactMenuContent,
  ComposerContactMenuSeparator,
  ComposerContactMenuTrigger,
  ComposerContactOption,
  ComposerContactOptions,
  ComposerDestination,
  ComposerField,
  ComposerFieldInput,
  ComposerFooter,
  ComposerHeader,
  ComposerInput,
  ComposerLabel,
  ComposerQuote,
  ComposerQuoteHeader,
  ComposerQuoteText,
  ComposerRecipient,
  ComposerRecipientCaret,
  ComposerRecipientDivider,
} from "@workspace/ui/components/blocks/composer";
import type { ComposerChannel } from "@workspace/ui/components/blocks/composer";
import { Editor } from "@workspace/ui/components/blocks/tiptap";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { parse } from "@workspace/utils/md-tiptap";
import { useState } from "react";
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
    "One draft and where it goes: a To row (person · channel), a rich-text editor, and the moves underneath. The recipient pill can open a contact menu to change who and where together. The block draws state; the caller owns it.",
  import:
    'import { Composer, ComposerHeader, ComposerRecipient, ComposerBody, ComposerInput, ComposerFooter } from "@workspace/ui/components/blocks/composer";',
  name: "Composer",
  status: "beta",
  whenNotToUse: [
    "Use EditorInput alone when the destination is fixed and obvious, like the reply box at the bottom of a thread.",
    "Don't put recipient data or send logic in the block. Keep it in the feature and compose the parts.",
    "Don't add props to the root to toggle regions. Leave a part out instead (no ComposerHeader means no To row).",
    "Several drafts at once (one per person): the parent switches between them and renders one Composer for the draft in front.",
  ],
  whenToUse: [
    "A draft whose destination is a choice: reply in the thread, DM, email, or comment on a PR or issue.",
    "Anywhere the Agent hands over a draft for review before it goes out.",
  ],
  related: ["Editor", "Menu", "Avatar", "Button"],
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
// Demos
// ---------------------------------------------------------------------------

function SingleRecipientDemo() {
  const priya = contact("priya:thread");
  return (
    <Composer className="w-full max-w-xl">
      <ComposerHeader>
        <ComposerLabel>To</ComposerLabel>
        <ComposerRecipient>
          <ComposerAvatar name={priya.person} />
          {priya.person}
          <ComposerRecipientDivider />
          <ComposerDestination>
            <ComposerChannelIcon channel={priya.channel} />
            <span>{priya.short}</span>
          </ComposerDestination>
          <ComposerRecipientCaret />
        </ComposerRecipient>
      </ComposerHeader>
      <ComposerBody>
        <Editor initialValue={parse(DRAFT)}>
          <ComposerInput placeholder="Write a reply…" />
        </Editor>
      </ComposerBody>
      <ComposerFooter>
        <Button size="sm" variant="primary">
          Send
        </Button>
      </ComposerFooter>
    </Composer>
  );
}

const SINGLE_CODE = `<Composer>
  <ComposerHeader>
    <ComposerLabel>To</ComposerLabel>
    <ComposerRecipient>
      <ComposerAvatar name={priya.person} />
      {priya.person}
      <ComposerRecipientDivider />
      <ComposerDestination>
        <ComposerChannelIcon channel={priya.channel} />
        <span>{priya.short}</span>
      </ComposerDestination>
      <ComposerRecipientCaret />
    </ComposerRecipient>
  </ComposerHeader>
  <ComposerBody>
    <Editor initialValue={parse(DRAFT)}>
      <ComposerInput placeholder="Write a reply…" />
    </Editor>
  </ComposerBody>
  <ComposerFooter>
    <Button size="sm" variant="primary">Send</Button>
  </ComposerFooter>
</Composer>`;

/** A pill that opens the contact menu. */
function RecipientMenu({
  value,
  onChange,
}: {
  value: Contact;
  onChange: (c: Contact) => void;
}) {
  return (
    <ComposerContactMenu>
      <ComposerContactMenuTrigger render={<ComposerRecipient />}>
        <ComposerAvatar name={value.person} />
        {value.person}
        <ComposerRecipientDivider />
        <ComposerDestination>
          <ComposerChannelIcon channel={value.channel} />
          <span>{value.short}</span>
        </ComposerDestination>
        <ComposerRecipientCaret />
      </ComposerContactMenuTrigger>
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

const MENU_CODE = `<ComposerContactMenu>
  <ComposerContactMenuTrigger render={<ComposerRecipient />}>
    <ComposerAvatar name={value.person} />
    {value.person}
    <ComposerRecipientDivider />
    <ComposerDestination>
      <ComposerChannelIcon channel={value.channel} />
      <span>{value.short}</span>
    </ComposerDestination>
    <ComposerRecipientCaret />
  </ComposerContactMenuTrigger>
  <ComposerContactMenuContent>
    <ComposerContactOptions value={value.id} onValueChange={pick}>
      {groups.map((g, gi) => (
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
</ComposerContactMenu>`;

function ContactMenuDemo() {
  const [value, setValue] = useState(() => contact("priya:thread"));
  return <RecipientMenu value={value} onChange={setValue} />;
}

function NoDraftDemo() {
  const maya = contact("maya:eng-377");
  return (
    <Composer className="w-full max-w-xl">
      <ComposerHeader>
        <ComposerLabel>To</ComposerLabel>
        <ComposerRecipient>
          <ComposerAvatar name={maya.person} />
          {maya.person}
          <ComposerRecipientDivider />
          <ComposerDestination>
            <ComposerChannelIcon channel={maya.channel} />
            <span>{maya.short}</span>
          </ComposerDestination>
          <ComposerRecipientCaret />
        </ComposerRecipient>
      </ComposerHeader>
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
    </Composer>
  );
}

const NO_DRAFT_CODE = `<Composer>
  <ComposerHeader>
    <ComposerLabel>To</ComposerLabel>
    <ComposerRecipient>
      <ComposerAvatar name={maya.person} />
      {maya.person}
      <ComposerRecipientDivider />
      <ComposerDestination>
        <ComposerChannelIcon channel={maya.channel} />
        <span>{maya.short}</span>
      </ComposerDestination>
      <ComposerRecipientCaret />
    </ComposerRecipient>
  </ComposerHeader>
  <ComposerBody>
    <Editor>
      <ComposerInput placeholder="The Agent couldn't tell what's blocking ENG-377. Write your nudge…" />
    </Editor>
  </ComposerBody>
  <ComposerFooter>
    <Button size="sm" variant="secondary">Hand back to Agent</Button>
    <Button size="sm" variant="primary">Nudge Maya</Button>
  </ComposerFooter>
</Composer>`;

function BareDemo() {
  return (
    <Composer className="w-full max-w-xl">
      <ComposerBody>
        <Editor>
          <ComposerInput placeholder="Write an internal note…" />
        </Editor>
      </ComposerBody>
      <ComposerFooter>
        <Button size="sm" variant="primary">
          Add note
        </Button>
      </ComposerFooter>
    </Composer>
  );
}

const BARE_CODE = `<Composer>
  <ComposerBody>
    <Editor>
      <ComposerInput placeholder="Write an internal note…" />
    </Editor>
  </ComposerBody>
  <ComposerFooter>
    <Button size="sm" variant="primary">Add note</Button>
  </ComposerFooter>
</Composer>`;

/** One pill, for the states grid. */
function Pill({ c }: { c: Contact }) {
  return (
    <ComposerRecipient>
      <ComposerAvatar name={c.person} />
      {c.person}
      <ComposerRecipientDivider />
      <ComposerDestination>
        <ComposerChannelIcon channel={c.channel} />
        <span>{c.short}</span>
      </ComposerDestination>
      <ComposerRecipientCaret />
    </ComposerRecipient>
  );
}

function StateRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-foreground-tertiary text-xs">
        {label}
      </span>
      {children}
    </div>
  );
}

/** A new email: the Agent drafted the subject too. */
function NewEmailDemo() {
  const lena = contact("lena:email");
  return (
    <Composer className="w-full max-w-xl">
      <ComposerHeader>
        <ComposerLabel>To</ComposerLabel>
        <ComposerRecipient>
          <ComposerAvatar name={lena.person} />
          {lena.person}
          <ComposerRecipientDivider />
          <ComposerDestination>
            <ComposerChannelIcon channel={lena.channel} />
            <span>lena@acme.com</span>
          </ComposerDestination>
          <ComposerRecipientCaret />
        </ComposerRecipient>
      </ComposerHeader>
      <ComposerField>
        <ComposerLabel>Subject</ComposerLabel>
        <ComposerFieldInput
          aria-label="Subject"
          defaultValue="Your CSV exports are fixed"
          placeholder="Add a subject"
        />
      </ComposerField>
      <ComposerBody>
        <Editor initialValue={parse(`Hi Lena,\n\n${DRAFT}`)}>
          <ComposerInput />
        </Editor>
      </ComposerBody>
      <ComposerFooter>
        <Button size="sm" variant="primary">
          Send email
        </Button>
      </ComposerFooter>
    </Composer>
  );
}

const NEW_EMAIL_CODE = `<Composer>
  <ComposerHeader>
    <ComposerLabel>To</ComposerLabel>
    <ComposerRecipient>…lena@acme.com</ComposerRecipient>
  </ComposerHeader>
  <ComposerField>
    <ComposerLabel>Subject</ComposerLabel>
    <ComposerFieldInput
      aria-label="Subject"
      defaultValue="Your CSV exports are fixed"
      placeholder="Add a subject"
    />
  </ComposerField>
  <ComposerBody>
    <Editor initialValue={draft}>
      <ComposerInput />
    </Editor>
  </ComposerBody>
  <ComposerFooter>
    <Button size="sm" variant="primary">Send email</Button>
  </ComposerFooter>
</Composer>`;

/** Replying in an email thread: the subject is the thread's. */
function EmailReplyDemo() {
  const sam = {
    channel: "email" as const,
    person: "Sam Patel",
    short: "#1838 on email",
  };
  return (
    <Composer className="w-full max-w-xl">
      <ComposerHeader>
        <ComposerLabel>To</ComposerLabel>
        <ComposerRecipient>
          <ComposerAvatar name={sam.person} />
          {sam.person}
          <ComposerRecipientDivider />
          <ComposerDestination>
            <ComposerChannelIcon channel={sam.channel} />
            <span>{sam.short}</span>
          </ComposerDestination>
          <ComposerRecipientCaret />
        </ComposerRecipient>
      </ComposerHeader>
      <ComposerField>
        <ComposerLabel>Subject</ComposerLabel>
        <span className="truncate text-foreground-secondary">
          Re: CSV export times out on large workspaces
        </span>
      </ComposerField>
      <ComposerBody>
        <Editor initialValue={parse(`Hi Sam,\n\n${DRAFT}`)}>
          <ComposerInput />
        </Editor>
      </ComposerBody>
      <ComposerFooter>
        <Button size="sm" variant="primary">
          Send
        </Button>
      </ComposerFooter>
    </Composer>
  );
}

const EMAIL_REPLY_CODE = `<ComposerField>
  <ComposerLabel>Subject</ComposerLabel>
  <span className="truncate text-foreground-secondary">
    Re: CSV export times out on large workspaces
  </span>
</ComposerField>`;

/**
 * Slack: a thread reply quotes the message it answers and can also go to
 * the channel; a channel post has neither. Switch with the pill's menu.
 */
function SlackDemo() {
  const [value, setValue] = useState(() => contact("lena:thread"));
  const inThread = value.id === "lena:thread";
  return (
    <Composer className="w-full max-w-xl">
      <ComposerHeader>
        <ComposerLabel>To</ComposerLabel>
        <RecipientMenu value={value} onChange={setValue} />
      </ComposerHeader>
      {inThread && (
        <ComposerQuote>
          <ComposerQuoteHeader>
            <ComposerAvatar name="Lena Ortiz" />
            Lena Ortiz
            <time>Mon 9:42 AM</time>
          </ComposerQuoteHeader>
          <ComposerQuoteText>
            CSV exports over 10k rows time out after 30s and the download stalls
            at 99%. This blocks our month-end reporting. Any update?
          </ComposerQuoteText>
        </ComposerQuote>
      )}
      <ComposerBody>
        <Editor key={value.id} initialValue={parse(`Hi Lena,\n\n${DRAFT}`)}>
          <ComposerInput />
        </Editor>
      </ComposerBody>
      <ComposerFooter>
        {inThread && (
          <label
            htmlFor="also-send"
            className="mr-auto flex items-center gap-1.5 pl-1 text-foreground-secondary text-xs"
          >
            <Checkbox id="also-send" />
            Also send to #acme-support
          </label>
        )}
        <Button size="sm" variant="primary">
          {inThread ? "Reply in thread" : "Post"}
        </Button>
      </ComposerFooter>
    </Composer>
  );
}

const SLACK_CODE = `<Composer>
  <ComposerHeader>
    <ComposerLabel>To</ComposerLabel>
    <RecipientMenu value={value} onChange={setValue} />
  </ComposerHeader>
  {inThread && (
    <ComposerQuote>
      <ComposerQuoteHeader>
        <ComposerAvatar name="Lena Ortiz" />
        Lena Ortiz
        <time>Mon 9:42 AM</time>
      </ComposerQuoteHeader>
      <ComposerQuoteText>
        CSV exports over 10k rows time out after 30s and the download
        stalls at 99%. This blocks our month-end reporting. Any update?
      </ComposerQuoteText>
    </ComposerQuote>
  )}
  <ComposerBody>
    <Editor key={value.id} initialValue={draft}>
      <ComposerInput />
    </Editor>
  </ComposerBody>
  <ComposerFooter>
    {inThread && (
      <label
            htmlFor="also-send"
            className="mr-auto flex items-center gap-1.5 pl-1 text-foreground-secondary text-xs">
        <Checkbox id="also-send" />
        Also send to #acme-support
      </label>
    )}
    <Button size="sm" variant="primary">
      {inThread ? "Reply in thread" : "Post"}
    </Button>
  </ComposerFooter>
</Composer>`;

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function RouteComponent() {
  const lena = contact("lena:thread");
  return (
    <DocPage meta={meta}>
      <DocSection
        title="One recipient"
        description="Replying in the customer's thread. The pill says who and where; the Agent's draft is ready to edit. Mod-Enter in the editor calls the Editor's onSubmit."
      >
        <Demo code={SINGLE_CODE}>
          <SingleRecipientDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="Contact menu"
        description="Who and where are picked together: every contact of every person in the loop, grouped by person, the current one first. The trigger renders a ComposerRecipient through Base UI's render prop."
      >
        <Demo code={MENU_CODE}>
          <ContactMenuDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="Email"
        description="A new email needs a subject: the Agent drafts it, ComposerField holds it, and it stays editable. A reply in an email thread keeps the thread's subject, shown read-only."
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
        description="The pill says where it lands: “Thread in #acme-support” or “#acme-support”. A thread reply quotes the message it answers, and like Slack it can also go to the channel. Switch between the two from the pill's menu."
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

      <DocSection
        title="Without a To row"
        description="Leave out ComposerHeader when the destination isn't a choice."
      >
        <Demo code={BARE_CODE}>
          <BareDemo />
        </Demo>
      </DocSection>

      <DocSection
        title="Recipient states"
        description="A button by default, so it can open the contact menu. Render a span for a pill that can't be changed."
      >
        <Demo
          className="flex-col items-start gap-3"
          code={`<ComposerRecipient>…</ComposerRecipient>
<ComposerRecipient render={<span />}>…</ComposerRecipient>`}
        >
          <StateRow label="Button">
            <Pill c={lena} />
          </StateRow>
          <StateRow label="Read-only">
            <ComposerRecipient render={<span />}>
              <ComposerAvatar name={lena.person} />
              {lena.person}
              <ComposerRecipientDivider />
              <ComposerDestination>
                <ComposerChannelIcon channel={lena.channel} />
                <span>{lena.short}</span>
              </ComposerDestination>
            </ComposerRecipient>
          </StateRow>
        </Demo>
      </DocSection>

      <DocSection
        title="Destinations"
        description="A channel icon and a short place. Long places truncate."
      >
        <Demo
          className="flex-col items-start gap-3"
          code={`<ComposerDestination>
  <ComposerChannelIcon channel="slack" />
  <span>#1851 on Slack</span>
</ComposerDestination>`}
        >
          {(
            [
              ["slack", "#1851 on Slack"],
              ["discord", "#1841 on Discord"],
              ["email", "Email"],
              ["github", "PR #874"],
              ["linear", "ENG-377"],
            ] as const
          ).map(([channel, place]) => (
            <StateRow key={channel} label={channel}>
              <ComposerDestination className="text-xs">
                <ComposerChannelIcon channel={channel} />
                <span>{place}</span>
              </ComposerDestination>
            </StateRow>
          ))}
        </Demo>
      </DocSection>

      <DocSection
        title="API"
        description="Props beyond the native element's. Every frame part (Composer, ComposerHeader, ComposerLabel, ComposerFooter, ComposerRecipient) takes Base UI's render prop. Menu parts take the Base UI Menu props."
      >
        <PropsTable
          rows={[
            {
              default: '<button type="button">',
              description:
                "Swap the element, e.g. <span /> for a read-only pill. ComposerContactMenuTrigger passes its own via render={<ComposerRecipient />}.",
              name: "ComposerRecipient.render",
              type: "ReactElement | (props) => ReactElement",
            },
            {
              description: "Which icon to draw.",
              name: "ComposerChannelIcon.channel",
              type: '"slack" | "discord" | "github" | "linear" | "email"',
            },
            {
              description: "Name for the initial-letter fallback and alt text.",
              name: "ComposerAvatar.name",
              type: "string",
            },
            {
              default: '"text"',
              description:
                "A native input without a frame; it fills the rest of its ComposerField. Use value or defaultValue for a drafted subject.",
              name: "ComposerFieldInput",
              type: "input props",
            },
            {
              default: "false",
              description:
                "EditorInput's props. Keeps the draft after Mod-Enter by default; the caller decides what happens on send.",
              name: "ComposerInput.clearOnSubmit",
              type: "boolean",
            },
          ]}
        />
      </DocSection>

      <DocSection title="Anatomy">
        <Anatomy
          code={`<Composer>
  <ComposerHeader>
    <ComposerLabel />
    <ComposerContactMenu>
      <ComposerContactMenuTrigger render={<ComposerRecipient />}>
        <ComposerAvatar />
        <ComposerRecipientDivider />
        <ComposerDestination>
          <ComposerChannelIcon />
        </ComposerDestination>
        <ComposerRecipientCaret />
      </ComposerContactMenuTrigger>
      <ComposerContactMenuContent>
        <ComposerContactOptions>
          <ComposerContactGroup>
            <ComposerContactGroupLabel />
            <ComposerContactOption />
          </ComposerContactGroup>
        </ComposerContactOptions>
      </ComposerContactMenuContent>
    </ComposerContactMenu>
  </ComposerHeader>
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
</Composer>`}
        />
      </DocSection>
    </DocPage>
  );
}
