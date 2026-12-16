/**
 * The draft composer on the expanded needs-you card (redone 2026-12-15).
 *
 * - Says where the message goes: each recipient is a contact, one person on
 *   one channel (contacts.ts), shown with the channel's icon and place.
 * - Lets you change it: one menu per recipient lists every contact of the
 *   loop's people and your teammates, grouped by person. Picking one sets
 *   who and where together.
 * - A group keeps one draft per person ("N of M"); any of them can be left
 *   out, and the main move follows ("Send all 3" → "Send 2").
 * - The editor is the thread reply composer's (`EditorInput`): the same
 *   formatting menu on selection, and Mod-Enter sends.
 *
 * LOCKED to "To pills" (2026-12-15): a To row with one pill per recipient,
 * person · channel, each pill its own menu. Rejected: a sentence above the
 * editor ("Reply to Priya Nair in #1851…") and the destination beside Send.
 */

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
  ComposerFooter,
  ComposerHeader,
  ComposerInput,
  ComposerLabel,
  ComposerRecipient,
  ComposerRecipientCaret,
  ComposerRecipientDivider,
} from "@workspace/ui/components/blocks/composer";
import type { JSONContent } from "@workspace/ui/components/blocks/tiptap";
import { Editor } from "@workspace/ui/components/blocks/tiptap";
import { MenuCheckboxItem } from "@workspace/ui/components/menu";
import { cn } from "@workspace/ui/lib/utils";
import { parse } from "@workspace/utils/md-tiptap";
import { useState } from "react";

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
  const bodyKey = `${r.current}:${contact?.person}`;
  const allSkipped = r.skipped.size === r.recipients.length && many;

  // Mod-Enter in the editor: the same move as the main button.
  const send = () => {
    if (!allSkipped) {
      props.onEvent({ type: "SEND" } as CardEvent);
    }
  };

  return (
    <Composer>
      <PillsHeader {...props} r={r} />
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
    </Composer>
  );
}

// ---------------------------------------------------------------------------
// To: one pill per recipient, person · channel, each its own menu
// ---------------------------------------------------------------------------

function PillsHeader(props: ComposerProps & { r: Recipients }) {
  const { loop, r } = props;
  const many = r.recipients.length > 1;
  const [openAt, setOpenAt] = useState<number | null>(null);
  return (
    <ComposerHeader>
      <ComposerLabel>To</ComposerLabel>
      {r.recipients.map((c, i) => (
        <ContactMenu
          key={`${i}-${c.id}`}
          loop={loop}
          value={c}
          onChange={(next) => r.replace(i, next)}
          // Single: no highlight. A group: the one you're editing.
          selected={many ? i === r.current : undefined}
          skip={
            many
              ? { on: r.skipped.has(i), toggle: () => r.toggleSkip(i) }
              : undefined
          }
          open={openAt === i}
          onOpenChange={(open) => {
            // A group: the first click picks whose draft you edit, the
            // next one opens the menu.
            if (open && many && i !== r.current) {
              r.select(i);
              return;
            }
            setOpenAt(open ? i : null);
          }}
        />
      ))}
      {many && (
        <span className="ml-auto text-foreground-tertiary text-xs tabular-nums">
          {r.current + 1} of {r.recipients.length}
        </span>
      )}
    </ComposerHeader>
  );
}

// ---------------------------------------------------------------------------
// The pill and its menu
// ---------------------------------------------------------------------------

/**
 * A recipient pill that opens every contact you could send this to, grouped
 * by person, the current person first. In a group, also "Send to Lena".
 *
 * Groups are the feed's, not the Composer block's (one draft): the feed
 * styles the selected, faded and left-out pills here.
 */
function ContactMenu({
  loop,
  value,
  onChange,
  selected,
  skip,
  open,
  onOpenChange,
}: {
  loop: FeedLoop;
  value: Contact;
  onChange: (c: Contact) => void;
  selected?: boolean;
  skip?: { on: boolean; toggle: () => void };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const groups = contactOptions(loop, value);
  const byId = new Map(groups.flatMap((g) => g.contacts).map((c) => [c.id, c]));
  const d = describeChannel(value.channel);
  return (
    <ComposerContactMenu open={open} onOpenChange={onOpenChange}>
      <ComposerContactMenuTrigger
        render={
          <ComposerRecipient
            className={cn(
              selected === true && "border-foreground-tertiary",
              selected === false && "opacity-70 hover:opacity-100",
              skip?.on && "line-through"
            )}
          />
        }
      >
        <ComposerAvatar name={value.person} />
        {value.person}
        <ComposerRecipientDivider />
        <ComposerDestination>
          <ComposerChannelIcon channel={d.icon} />
          <span>{d.short}</span>
        </ComposerDestination>
        <ComposerRecipientCaret />
      </ComposerContactMenuTrigger>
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
