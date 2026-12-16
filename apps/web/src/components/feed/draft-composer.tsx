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

import { Avatar } from "@workspace/ui/components/avatar";
import type { JSONContent } from "@workspace/ui/components/blocks/tiptap";
import { Editor, EditorInput } from "@workspace/ui/components/blocks/tiptap";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import { Discord, GitHub, Linear, Slack } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import { parse } from "@workspace/utils/md-tiptap";
import { ChevronDown, Mail } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { ActionBar } from "./action-bar";
import { PILL } from "./card-pieces";
import type { CardContent } from "./card-content";
import {
  contactOptions,
  defaultRecipients,
  describeChannel,
  firstName,
} from "./contacts";
import type { ChannelIcon, Contact } from "./contacts";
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
    <div className="flex flex-col rounded-md border bg-background-secondary">
      <PillsHeader {...props} r={r} />
      <div className={cn(skippedNow && "opacity-50")}>
        <Editor
          key={`${loop.id}-${bodyKey}`}
          initialValue={bodies[bodyKey] ?? draftFor(loop, contact, many)}
          onValueChange={(v) => setBodies((b) => ({ ...b, [bodyKey]: v }))}
          onSubmit={send}
        >
          <EditorInput
            clearOnSubmit={false}
            placeholder={
              loop.ready.kind === "nothing"
                ? `${loop.ready.reason}. Write your reply…`
                : "Write a reply…"
            }
            className="min-h-24 cursor-text rounded-none border-0 px-3 py-2.5 text-sm focus-within:border-0 focus-within:ring-0"
          />
        </Editor>
      </div>
      <div className="px-2 pb-2">
        <ActionBar
          state={props.state}
          content={props.content}
          onEvent={props.onEvent}
          mainLabel={mainLabel(loop, r)}
          mainDisabled={allSkipped}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// To: one pill per recipient, person · channel, each its own menu
// ---------------------------------------------------------------------------

function PillsHeader(props: ComposerProps & { r: Recipients }) {
  const { loop, r } = props;
  const many = r.recipients.length > 1;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5 text-sm">
      <span className="text-foreground-secondary">To</span>
      {r.recipients.map((c, i) => {
        const skipped = r.skipped.has(i);
        const selected = many && i === r.current;
        return (
          <ContactMenu
            key={`${i}-${c.id}`}
            loop={loop}
            value={c}
            onChange={(next) => r.replace(i, next)}
            skip={many ? { on: skipped, toggle: () => r.toggleSkip(i) } : undefined}
          >
            <button
              type="button"
              // A group: the first click picks whose draft you edit, the
              // next one opens the menu.
              onPointerDown={(e) => {
                if (many && i !== r.current) {
                  e.preventDefault();
                  r.select(i);
                }
              }}
              className={cn(
                PILL,
                "pl-[3px] hover:bg-background-primary",
                selected && "border-foreground-tertiary",
                many && !selected && "opacity-70 hover:opacity-100",
                skipped && "line-through"
              )}
            >
              <Avatar variant="user" size="sm" fallback={c.person} />
              {c.person}
              <span className="text-foreground-tertiary">·</span>
              <Destination contact={c} />
              <ChevronDown className="size-3 text-foreground-tertiary" />
            </button>
          </ContactMenu>
        );
      })}
      {many && (
        <span className="ml-auto text-foreground-tertiary text-xs tabular-nums">
          {r.current + 1} of {r.recipients.length}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared: the destination, the menu
// ---------------------------------------------------------------------------

function ChannelGlyph({ icon }: { icon: ChannelIcon }) {
  const cls = "size-3 shrink-0";
  switch (icon) {
    case "slack": {
      return <Slack className={cls} />;
    }
    case "discord": {
      return <Discord className={cls} />;
    }
    case "github": {
      return <GitHub className={cls} />;
    }
    case "linear": {
      return <Linear className={cls} />;
    }
    default: {
      return <Mail className={cn(cls, "text-foreground-secondary")} />;
    }
  }
}

/** Icon + short place: "#1851 on Slack", "Slack DM", "PR #874". */
function Destination({ contact }: { contact: Contact }) {
  const d = describeChannel(contact.channel);
  return (
    <span className="flex min-w-0 items-center gap-1 text-foreground-secondary">
      <ChannelGlyph icon={d.icon} />
      <span className="truncate">{d.short}</span>
    </span>
  );
}

/**
 * Every contact you could send this to, grouped by person, the current
 * person first. In a group, also "Leave Lena out".
 */
function ContactMenu({
  loop,
  value,
  onChange,
  skip,
  children,
}: {
  loop: FeedLoop;
  value: Contact;
  onChange: (c: Contact) => void;
  skip?: { on: boolean; toggle: () => void };
  children: ReactNode;
}) {
  const groups = contactOptions(loop, value);
  const byId = new Map(groups.flatMap((g) => g.contacts).map((c) => [c.id, c]));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-72 overflow-y-auto">
        {skip && (
          <>
            <DropdownMenuCheckboxItem
              checked={!skip.on}
              onCheckedChange={() => skip.toggle()}
            >
              Send to {firstName(value.person)}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuRadioGroup
          value={value.id}
          onValueChange={(id) => {
            const next = byId.get(id);
            if (next) {
              onChange(next);
            }
          }}
        >
          {groups.map((g, gi) => (
            <DropdownMenuGroup key={g.person}>
              {gi > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className="flex items-center gap-1.5 text-foreground-secondary text-xs">
                <Avatar variant="user" size="sm" fallback={g.person} />
                {g.person}
              </DropdownMenuLabel>
              {g.contacts.map((c) => {
                const d = describeChannel(c.channel);
                return (
                  <DropdownMenuRadioItem key={c.id} value={c.id}>
                    <span className="flex min-w-0 items-center gap-2">
                      <ChannelGlyph icon={d.icon} />
                      <span className="truncate">{d.detail}</span>
                    </span>
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
