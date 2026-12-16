/**
 * The draft composer on the expanded needs-you card.
 *
 * - Says where the message goes in the platform's color and a sentence:
 *   "Reply to Lena in the thread · #acme-support" (contacts.ts: a person on
 *   a channel). The platform name is left to the color and icon.
 * - Lets you change it: the person and the place in the sentence each open
 *   the contact menu (every contact of the loop's people and your
 *   teammates, grouped by person). They look like the rest of the sentence
 *   until hovered; a tooltip says what they change.
 * - A group keeps one draft per person ("N of M"). The strip above the
 *   chrome picks whose draft you edit; any can be left out from their menu,
 *   and the main move follows ("Send all 3" → "Send 2").
 * - New emails get a subject the Agent drafted; email thread replies keep
 *   the thread's "Re:" subject.
 * - The editor is the thread reply composer's (`EditorInput`): the same
 *   formatting menu on selection, and Mod-Enter sends.
 *
 * LOCKED to "chrome with a sentence" (2026-12-16), chosen in the UI Studio
 * (Blocks → Composer explorations). Replaces the To pills of 2026-12-15.
 */

import {
  Composer,
  ComposerAvatar,
  ComposerBand,
  ComposerBody,
  ComposerChannelIcon,
  ComposerCard,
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
  ComposerSentence,
  ComposerSentencePart,
} from "@workspace/ui/components/blocks/composer";
import type { JSONContent } from "@workspace/ui/components/blocks/tiptap";
import { Editor } from "@workspace/ui/components/blocks/tiptap";
import { MenuCheckboxItem } from "@workspace/ui/components/menu";
import { cn } from "@workspace/ui/lib/utils";
import { parse } from "@workspace/utils/md-tiptap";
import { useState } from "react";
import type { ReactNode } from "react";

import { ActionBar } from "./action-bar";
import type { CardContent } from "./card-content";
import {
  contactOptions,
  defaultRecipients,
  describeChannel,
  firstName,
} from "./contacts";
import type { Contact } from "./contacts";
import type { CardEvent, CardState } from "./machine";
import type { FeedLoop } from "./mock-loops";

interface ComposerProps {
  loop: FeedLoop;
  state: CardState;
  content: CardContent;
  onEvent: (event: CardEvent) => void;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

function useRecipients(loop: FeedLoop) {
  const [recipients, setRecipients] = useState(() => defaultRecipients(loop));
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set());
  const [current, setCurrent] = useState(0);
  return {
    current,
    recipients,
    replace(i: number, contact: Contact) {
      setRecipients(recipients.map((r, j) => (j === i ? contact : r)));
    },
    select: setCurrent,
    skipped,
    toggleSkip(i: number) {
      const next = new Set(skipped);
      if (next.has(i)) {
        next.delete(i);
      } else {
        next.add(i);
      }
      setSkipped(next);
    },
  };
}

type Recipients = ReturnType<typeof useRecipients>;

/** The Agent's draft for this person; a group's opens with their name. */
function draftFor(loop: FeedLoop, contact: Contact | undefined, many: boolean) {
  if (loop.ready.kind !== "draft") {
    return [];
  }
  const body =
    many && contact
      ? `Hi ${firstName(contact.person)},\n\n${loop.ready.body}`
      : loop.ready.body;
  return parse(body);
}

/** "Send all 3" → "Send 2" / "Send to Lena"; "Nudge Ana" → "Nudge Maya". */
function mainLabel(loop: FeedLoop, r: Recipients): string | undefined {
  const sending = r.recipients.filter((_, i) => !r.skipped.has(i));
  if (r.recipients.length > 1) {
    if (sending.length === r.recipients.length) {
      return undefined;
    }
    const only = sending[0];
    return sending.length === 1 && only
      ? `Send to ${firstName(only.person)}`
      : `Send ${sending.length}`;
  }
  const only = sending[0];
  if (only && loop.primaryLabel.startsWith("Nudge ")) {
    return `Nudge ${firstName(only.person)}`;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// The composer
// ---------------------------------------------------------------------------

export function DraftComposer(props: ComposerProps) {
  const { loop } = props;
  const r = useRecipients(loop);
  const many = r.recipients.length > 1;
  const contact = r.recipients[r.current];
  const skippedNow = r.skipped.has(r.current);
  // Edits survive switching people; changing the person starts over.
  const [bodies, setBodies] = useState<Record<string, JSONContent[]>>({});
  const bodyKey = `${r.current}:${contact?.id}`;
  const allSkipped = r.skipped.size === r.recipients.length && many;

  // Mod-Enter in the editor: the same move as the main button.
  const send = () => {
    if (!allSkipped) {
      props.onEvent({ type: "SEND" } as CardEvent);
    }
  };

  if (!contact) {
    return null;
  }
  const icon = describeChannel(contact.channel).icon;
  const skip = many
    ? {
        on: r.skipped.has(r.current),
        toggle: () => r.toggleSkip(r.current),
      }
    : undefined;
  const subject = subjectFor(loop, contact);

  return (
    <div className="flex flex-col gap-2">
      {many && <PeopleStrip r={r} />}
      <Composer channel={icon}>
        <ComposerBand>
          <ComposerChannelIcon channel={icon} />
          <ComposerSentence className={cn(skippedNow && "line-through")}>
            <Sentence
              contact={contact}
              menu={{
                loop,
                onChange: (next) => r.replace(r.current, next),
                skip,
              }}
            />
          </ComposerSentence>
        </ComposerBand>
        <ComposerCard>
          {subject && (
            <ComposerField className="border-b pb-2.5">
              {subject.editable ? (
                <ComposerFieldInput
                  key={bodyKey}
                  aria-label="Subject"
                  defaultValue={subject.text}
                  className="font-medium"
                />
              ) : (
                <span className="truncate text-foreground-secondary">
                  {subject.text}
                </span>
              )}
            </ComposerField>
          )}
          <ComposerBody className={cn(skippedNow && "opacity-50")}>
            <Editor
              key={`${loop.id}-${bodyKey}`}
              initialValue={bodies[bodyKey] ?? draftFor(loop, contact, many)}
              onValueChange={(v) => setBodies((b) => ({ ...b, [bodyKey]: v }))}
              onSubmit={send}
            >
              <ComposerInput
                placeholder={
                  loop.ready.kind === "nothing"
                    ? `${loop.ready.reason}. Write your reply…`
                    : "Write a reply…"
                }
              />
            </Editor>
          </ComposerBody>
          <ComposerFooter>
            <ActionBar
              state={props.state}
              content={props.content}
              onEvent={props.onEvent}
              mainLabel={mainLabel(loop, r)}
              mainDisabled={allSkipped}
            />
          </ComposerFooter>
        </ComposerCard>
      </Composer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Where it goes, as a sentence
// ---------------------------------------------------------------------------

/** "#acme-support on Slack" → "#acme-support": the color says Slack. */
const placeName = (place: string) => place.replace(/ on (Slack|Discord)$/, "");

/**
 * The sentence for a contact. Each word you can change (the person, the
 * place) opens the contact menu.
 */
function Sentence({
  contact,
  menu,
}: {
  contact: Contact;
  menu: Omit<ContactMenuProps, "value" | "hint" | "children">;
}) {
  const part = (hint: string, children: ReactNode) => (
    <ContactMenu {...menu} value={contact} hint={hint}>
      {children}
    </ContactMenu>
  );
  const who = part("Change who it goes to", firstName(contact.person));
  const where = (text: string) => part("Change where it goes", text);
  const c = contact.channel;
  switch (c.kind) {
    case "thread": {
      return c.provider === "email" ? (
        <>
          Reply to {who} in {where("the email thread")}
        </>
      ) : (
        <>
          Reply to {who} in {where("the thread")} · {where(placeName(c.place))}
        </>
      );
    }
    case "slack_dm": {
      return <>Message {who} directly</>;
    }
    case "slack_channel": {
      return (
        <>
          Post in {where(c.name)} for {who}
        </>
      );
    }
    case "email": {
      return (
        <>
          Email {who} at {where(c.address)}
        </>
      );
    }
    default: {
      return (
        <>
          Comment on {where(c.ref)} for {who}
        </>
      );
    }
  }
}

/**
 * A new email gets the Agent's subject (editable); a reply in an email
 * thread keeps the thread's. Other channels have none.
 */
function subjectFor(
  loop: FeedLoop,
  contact: Contact
): { text: string; editable: boolean } | undefined {
  const c = contact.channel;
  if (c.kind === "thread" && c.provider === "email") {
    const thread = loop.threads.find((t) => t.shortId === c.shortId);
    return thread
      ? { editable: false, text: `Re: ${thread.title}` }
      : undefined;
  }
  if (c.kind === "email") {
    const thread = loop.threads.find((t) => t.customer.name === contact.person);
    const topic =
      loop.subject.kind === "thread" ? thread?.title : loop.subject.title;
    return { editable: true, text: topic ?? "" };
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// A group: whose draft you're editing
// ---------------------------------------------------------------------------

/**
 * One draft per person: pick whose you edit. Left-out people are struck
 * through. The block holds one draft; this strip is the feed's.
 */
function PeopleStrip({ r }: { r: Recipients }) {
  return (
    <div className="flex items-center gap-1 text-xs">
      {r.recipients.map((c, i) => (
        <button
          key={`${i}-${c.id}`}
          type="button"
          onClick={() => r.select(i)}
          aria-pressed={i === r.current}
          className={cn(
            "flex h-6 items-center gap-1.5 rounded-full pr-2.5 pl-1 transition-colors",
            i === r.current
              ? "bg-background-tertiary text-foreground-primary"
              : "text-foreground-tertiary hover:text-foreground-secondary",
            r.skipped.has(i) && "line-through"
          )}
        >
          <ComposerAvatar name={c.person} />
          {firstName(c.person)}
          <ComposerChannelIcon channel={describeChannel(c.channel).icon} />
        </button>
      ))}
      <span className="ml-auto text-foreground-tertiary tabular-nums">
        {r.current + 1} of {r.recipients.length}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The contact menu, opened from a word in the sentence
// ---------------------------------------------------------------------------

/**
 * Every contact you could send this draft to, grouped by person, the current
 * person first. In a group, also "Send to Lena".
 */
interface ContactMenuProps {
  loop: FeedLoop;
  value: Contact;
  onChange: (c: Contact) => void;
  skip?: { on: boolean; toggle: () => void };
  hint: string;
  children: ReactNode;
}

function ContactMenu({
  loop,
  value,
  onChange,
  skip,
  hint,
  children,
}: ContactMenuProps) {
  const groups = contactOptions(loop, value);
  const byId = new Map(groups.flatMap((g) => g.contacts).map((c) => [c.id, c]));
  return (
    <ComposerContactMenu>
      <ComposerSentencePart hint={hint} render={<ComposerContactMenuTrigger />}>
        {children}
      </ComposerSentencePart>
      <ComposerContactMenuContent>
        {skip && (
          <>
            <MenuCheckboxItem
              checked={!skip.on}
              closeOnClick
              onCheckedChange={() => skip.toggle()}
            >
              Send to {firstName(value.person)}
            </MenuCheckboxItem>
            <ComposerContactMenuSeparator />
          </>
        )}
        <ComposerContactOptions
          value={value.id}
          onValueChange={(id: string) => {
            const next = byId.get(id);
            if (next) {
              onChange(next);
            }
          }}
        >
          {groups.map((g, gi) => (
            <ComposerContactGroup key={g.person}>
              {gi > 0 && <ComposerContactMenuSeparator />}
              <ComposerContactGroupLabel>
                <ComposerAvatar name={g.person} />
                {g.person}
              </ComposerContactGroupLabel>
              {g.contacts.map((c) => {
                const cd = describeChannel(c.channel);
                return (
                  <ComposerContactOption key={c.id} value={c.id}>
                    <ComposerChannelIcon channel={cd.icon} />
                    <span>{cd.detail}</span>
                  </ComposerContactOption>
                );
              })}
            </ComposerContactGroup>
          ))}
        </ComposerContactOptions>
      </ComposerContactMenuContent>
    </ComposerContactMenu>
  );
}
