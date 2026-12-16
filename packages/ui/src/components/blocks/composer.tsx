"use client";

/**
 * Composer: write a message and say where it goes.
 *
 * One draft: a block of parts the caller arranges, with no data model of
 * its own. The caller owns who it goes to and what Send does. Several
 * drafts (one per person) are the parent's job: it switches between them
 * and renders one Composer for the draft in front.
 *
 *   Composer
 *   ├─ ComposerHeader                 the "To" row
 *   │  ├─ ComposerLabel               "To"
 *   │  └─ ComposerRecipient           one pill: person · destination
 *   │     ├─ ComposerAvatar
 *   │     ├─ ComposerRecipientDivider
 *   │     ├─ ComposerDestination  →  ComposerChannelIcon + place
 *   │     └─ ComposerRecipientCaret
 *   ├─ ComposerField                  another row: Subject (email), Cc…
 *   │  ├─ ComposerLabel
 *   │  └─ ComposerFieldInput
 *   ├─ ComposerQuote                  the message a thread reply answers
 *   │  ├─ ComposerQuoteHeader         avatar, author, time
 *   │  └─ ComposerQuoteText
 *   ├─ ComposerBody                   wraps <Editor><ComposerInput/></Editor>
 *   └─ ComposerFooter                 the moves, main one last
 *
 * The contact menu is a Base UI Menu whose trigger renders a recipient:
 *
 *   ComposerContactMenu
 *   ├─ ComposerContactMenuTrigger render={<ComposerRecipient />}
 *   └─ ComposerContactMenuContent
 *      └─ ComposerContactOptions      one radio group across all people
 *         └─ ComposerContactGroup
 *            ├─ ComposerContactGroupLabel
 *            └─ ComposerContactOption
 */

import { useRender } from "@base-ui/react/use-render";
import { Avatar } from "@workspace/ui/components/avatar";
import { EditorInput } from "@workspace/ui/components/blocks/tiptap";
import { Discord, GitHub, Linear, Slack } from "@workspace/ui/components/icons";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@workspace/ui/components/menu";
import { cn } from "@workspace/ui/lib/utils";
import { cva } from "class-variance-authority";
import { ChevronDown, Mail } from "lucide-react";
import type * as React from "react";

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

function Composer({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        "flex flex-col rounded-md border bg-background-secondary",
        className
      ),
      "data-slot": "composer",
      ...props,
    },
    render,
  });
}

/** The "To" row: a label, the recipients, and an optional count. */
function ComposerHeader({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        "flex flex-wrap items-center gap-1.5 px-3 pt-2.5 text-sm",
        className
      ),
      "data-slot": "composer-header",
      ...props,
    },
    render,
  });
}

function ComposerLabel({
  className,
  render,
  ...props
}: useRender.ComponentProps<"span">) {
  return useRender({
    defaultTagName: "span",
    props: {
      className: cn("text-foreground-secondary", className),
      "data-slot": "composer-label",
      ...props,
    },
    render,
  });
}

/**
 * A row under the To row: the subject of a new email, later Cc. Put a
 * ComposerLabel and a ComposerFieldInput (or anything) inside.
 */
function ComposerField({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        "flex min-w-0 items-center gap-1.5 px-3 pt-2.5 text-sm",
        className
      ),
      "data-slot": "composer-field",
      ...props,
    },
    render,
  });
}

/** A frameless one-line input that fills the rest of its ComposerField. */
function ComposerFieldInput({
  className,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <input
      data-slot="composer-field-input"
      type="text"
      className={cn(
        "h-5 min-w-0 flex-1 bg-transparent text-foreground-primary text-sm outline-none placeholder:text-foreground-tertiary",
        className
      )}
      {...props}
    />
  );
}

// ---------------------------------------------------------------------------
// Quote: the message a thread reply answers
// ---------------------------------------------------------------------------

/**
 * The message this reply answers, e.g. the Slack message whose thread it
 * goes into. Sits between the header and the body.
 */
function ComposerQuote({
  className,
  render,
  ...props
}: useRender.ComponentProps<"blockquote">) {
  return useRender({
    defaultTagName: "blockquote",
    props: {
      className: cn(
        "mx-3 mt-2.5 flex flex-col gap-0.5 border-border-primary border-l-2 pl-2.5 text-xs",
        className
      ),
      "data-slot": "composer-quote",
      ...props,
    },
    render,
  });
}

/** Who wrote it and when: put a ComposerAvatar, the name and a time inside. */
function ComposerQuoteHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-quote-header"
      className={cn(
        "flex items-center gap-1.5 font-medium text-foreground-secondary [&_time]:font-normal [&_time]:text-foreground-tertiary",
        className
      )}
      {...props}
    />
  );
}

/** The message, cut to two lines. */
function ComposerQuoteText({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="composer-quote-text"
      className={cn("line-clamp-2 text-foreground-secondary", className)}
      {...props}
    />
  );
}

// ---------------------------------------------------------------------------
// Recipient pill
// ---------------------------------------------------------------------------

const composerRecipientVariants = cva(
  [
    "flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border bg-background-tertiary px-2 text-foreground-primary text-xs outline-none",
    "has-[>[data-slot=avatar]:first-child]:pl-[3px]",
    "focus-visible:ring-[3px] focus-visible:ring-ring/50",
    "[&:is(button)]:hover:bg-background-primary",
  ].join(" ")
);

/**
 * One recipient: a person on one channel. A button by default, so it can be
 * a menu trigger; `render={<span />}` for a read-only pill.
 */
function ComposerRecipient({
  className,
  render,
  ...props
}: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    props: {
      className: cn(composerRecipientVariants(), className),
      type: render ? undefined : "button",
      ...props,
      // Last: a menu trigger rendering this pill passes its own data-slot.
      "data-slot": "composer-recipient",
    },
    render,
  });
}

function ComposerAvatar({
  name,
  src,
  className,
}: {
  name: string;
  src?: string | null;
  className?: string;
}) {
  return (
    <Avatar
      variant="user"
      size="sm"
      fallback={name}
      src={src}
      alt={name}
      className={className}
    />
  );
}

function ComposerRecipientDivider({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      aria-hidden
      data-slot="composer-recipient-divider"
      className={cn("text-foreground-tertiary", className)}
      {...props}
    >
      ·
    </span>
  );
}

function ComposerRecipientCaret({
  className,
  ...props
}: React.ComponentProps<typeof ChevronDown>) {
  return (
    <ChevronDown
      aria-hidden
      data-slot="composer-recipient-caret"
      className={cn("size-3 text-foreground-tertiary", className)}
      {...props}
    />
  );
}

/** Where it goes: a channel icon and a short place, truncated. */
function ComposerDestination({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="composer-destination"
      className={cn(
        "flex min-w-0 items-center gap-1 text-foreground-secondary [&>span]:truncate",
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

export type ComposerChannel =
  | "slack"
  | "discord"
  | "github"
  | "linear"
  | "email";

function ComposerChannelIcon({
  channel,
  className,
}: {
  channel: ComposerChannel;
  className?: string;
}) {
  const cls = cn("size-3 shrink-0", className);
  switch (channel) {
    case "slack": {
      return <Slack data-slot="composer-channel-icon" className={cls} />;
    }
    case "discord": {
      return <Discord data-slot="composer-channel-icon" className={cls} />;
    }
    case "github": {
      return <GitHub data-slot="composer-channel-icon" className={cls} />;
    }
    case "linear": {
      return <Linear data-slot="composer-channel-icon" className={cls} />;
    }
    default: {
      return (
        <Mail
          data-slot="composer-channel-icon"
          className={cn("text-foreground-secondary", cls)}
        />
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

/** Holds the editor. */
function ComposerBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="composer-body" className={className} {...props} />;
}

/**
 * The thread reply editor without its own frame: the composer is the frame.
 * Must sit inside `<Editor>`; Mod-Enter calls the Editor's `onSubmit`.
 */
function ComposerInput({
  className,
  clearOnSubmit = false,
  ...props
}: React.ComponentProps<typeof EditorInput>) {
  return (
    <EditorInput
      data-slot="composer-input"
      clearOnSubmit={clearOnSubmit}
      className={cn(
        "min-h-24 cursor-text rounded-none border-0 px-3 py-2.5 text-sm focus-within:border-0 focus-within:ring-0",
        className
      )}
      {...props}
    />
  );
}

/** The moves under the draft, right-aligned; put the main one last. */
function ComposerFooter({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        "flex min-w-0 items-center justify-end gap-1 px-2 pb-2",
        className
      ),
      "data-slot": "composer-footer",
      ...props,
    },
    render,
  });
}

// ---------------------------------------------------------------------------
// Contact menu
// ---------------------------------------------------------------------------

const ComposerContactMenu = Menu;
const ComposerContactMenuTrigger = MenuTrigger;
const ComposerContactMenuSeparator = MenuSeparator;
const ComposerContactOptions = MenuRadioGroup;
const ComposerContactGroup = MenuGroup;

function ComposerContactMenuContent({
  className,
  ...props
}: React.ComponentProps<typeof MenuContent>) {
  return (
    <MenuContent
      data-slot="composer-contact-menu-content"
      className={cn("max-h-80 w-72 overflow-y-auto", className)}
      {...props}
    />
  );
}

/** A person heading in the menu; put a `ComposerAvatar` before the name. */
function ComposerContactGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof MenuGroupLabel>) {
  return (
    <MenuGroupLabel
      data-slot="composer-contact-group-label"
      className={cn(
        "flex items-center gap-1.5 text-foreground-secondary text-xs",
        className
      )}
      {...props}
    />
  );
}

/** One contact: put a `ComposerChannelIcon` and its long description inside. */
function ComposerContactOption({
  className,
  children,
  closeOnClick = true,
  ...props
}: React.ComponentProps<typeof MenuRadioItem>) {
  return (
    <MenuRadioItem
      data-slot="composer-contact-option"
      closeOnClick={closeOnClick}
      className={className}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-2 [&>span]:truncate">
        {children}
      </span>
    </MenuRadioItem>
  );
}

export {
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
  composerRecipientVariants,
};
