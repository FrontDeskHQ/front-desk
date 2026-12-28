"use client";

/**
 * Composer: write a message and say where it goes.
 *
 * One draft: a block of parts the caller arranges, with no data model of
 * its own. The caller owns who it goes to and what Send does. Several
 * drafts (one per person) are the parent's job: it switches between them
 * and renders one Composer for the draft in front.
 *
 * The frame is the color of the platform the draft goes to, and its band
 * says where in a sentence (locked 2026-12-16, chosen in the UI Studio's
 * Composer explorations; the To row with recipient pills is gone):
 *
 *   Composer channel="slack"          platform color; primary buttons inside
 *   │                                 (Send) take it too
 *   ├─ ComposerBand                   the strip above the card
 *   │  ├─ ComposerChannelIcon
 *   │  └─ ComposerSentence            "Reply to Lena in the thread · #acme"
 *   │     └─ ComposerSentencePart     a word you can change: muted until
 *   │                                 hovered, with a tooltip
 *   └─ ComposerCard                   the surface inside the frame
 *      ├─ ComposerField               a row: Subject (email), Cc…
 *      │  ├─ ComposerLabel
 *      │  └─ ComposerFieldInput
 *      ├─ ComposerQuote               the message a thread reply answers
 *      │  ├─ ComposerQuoteHeader      avatar, author, time
 *      │  └─ ComposerQuoteText
 *      ├─ ComposerBody                wraps <Editor><ComposerInput/></Editor>
 *      └─ ComposerFooter              the moves, main one last
 *
 * The contact menu is a Base UI Menu opened from a sentence part:
 *
 *   ComposerContactMenu
 *   ├─ ComposerSentencePart render={<ComposerContactMenuTrigger />}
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@workspace/ui/components/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import { Mail, MessageSquare } from "lucide-react";
import type * as React from "react";

export type ComposerChannel =
  | "slack"
  | "discord"
  | "github"
  | "linear"
  | "email"
  /** Written and read in FrontDesk itself. */
  | "thread";

// ---------------------------------------------------------------------------
// Frame: the platform's color around the card
// ---------------------------------------------------------------------------

/**
 * Platform colors, toned to one strength (Linear's): the same lightness and
 * similar chroma, so no platform shouts louder than another.
 */
const composerPlatformColors: Record<ComposerChannel, string> = {
  discord: "oklch(0.57 0.14 265)",
  email: "oklch(0.57 0.13 250)",
  github: "oklch(0.5 0.015 260)",
  linear: "oklch(0.57 0.14 277)",
  slack: "oklch(0.47 0.1 318)",
  thread: "oklch(0.5 0.015 260)",
};

/**
 * The frame, in the color of the platform the draft goes to. Built like the
 * primary button (strong bevel, ring tinted by the fill). Sets the brand
 * color for its subtree, so primary buttons inside (Send) take the platform
 * color with no extra props.
 */
function Composer({
  channel,
  className,
  style,
  render,
  ...props
}: useRender.ComponentProps<"div"> & { channel: ComposerChannel }) {
  const color = composerPlatformColors[channel];
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        // Outer radius = the card's (8px) + the padding (4px).
        "surface-frame surface-frame-elevation-sm surface-frame-bevel-strong flex flex-col rounded-[12px] p-1 pt-0 before:bg-(--composer-platform) [--surface-frame-ring-color:color-mix(in_oklch,var(--composer-platform)_60%,transparent)]!",
        className
      ),
      "data-channel": channel,
      style: {
        // Both: utilities read --brand, but the primary button's ring,
        // shadow and hover read --color-brand, which :root resolves once.
        "--brand": color,
        "--color-brand": color,
        "--composer-platform": color,
        ...style,
      } as React.CSSProperties,
      ...props,
      "data-slot": "composer",
    },
    render,
  });
}

/** The strip above the card: a channel icon and the sentence. */
function ComposerBand({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        "flex min-h-8 items-center gap-1.5 px-2 py-1 text-white/70 text-xs [&>[data-slot=composer-channel-icon]]:size-3.5 [&>[data-slot=composer-channel-icon]]:text-white",
        className
      ),
      "data-slot": "composer-band",
      ...props,
    },
    render,
  });
}

/**
 * Where the draft goes, as a sentence: "Reply to Lena in the thread ·
 * #acme-support". The verb carries what sending does; the platform name is
 * left to the color and icon.
 */
function ComposerSentence({
  className,
  render,
  ...props
}: useRender.ComponentProps<"p">) {
  return useRender({
    defaultTagName: "p",
    props: {
      className: cn("min-w-0", className),
      "data-slot": "composer-sentence",
      ...props,
    },
    render,
  });
}

/**
 * A word in the sentence you can change. Looks like the rest of the
 * sentence until hovered: then it turns primary, and after a beat a tooltip
 * (`hint`) says what clicking it changes. A button by default; pass
 * `render={<ComposerContactMenuTrigger />}` to open the contact menu.
 */
function ComposerSentencePart({
  hint,
  className,
  render,
  ...props
}: useRender.ComponentProps<"button"> & { hint: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={600}
        render={render as React.ReactElement | undefined}
        data-slot="composer-sentence-part"
        className={cn(
          "rounded-sm outline-none transition-colors duration-100 ease-out hover:text-white focus-visible:text-white focus-visible:ring-2 focus-visible:ring-white/60 data-popup-open:text-white",
          className
        )}
        {...(props as React.ComponentProps<typeof TooltipTrigger>)}
      />
      <TooltipContent side="top" sideOffset={4}>
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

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
    case "thread": {
      return (
        <MessageSquare data-slot="composer-channel-icon" className={cls} />
      );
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
// Card: the surface inside the frame
// ---------------------------------------------------------------------------

/** The surface inside the frame that holds the draft. */
function ComposerCard({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    props: {
      className: cn(
        "surface-frame surface-frame-elevation-xs surface-frame-bevel-subtle flex flex-col rounded-md before:bg-background-secondary",
        className
      ),
      "data-slot": "composer-card",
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
 * A row at the top of the card: the subject of a new email, later Cc. Put a
 * ComposerFieldInput (or anything) inside, with a ComposerLabel if needed.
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
 * goes into. Sits at the top of the card.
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

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

/** Holds the editor. */
function ComposerBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="composer-body" className={className} {...props} />;
}

/**
 * The thread reply editor without its own frame: the card is the frame.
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
  ComposerLabel,
  ComposerQuote,
  ComposerQuoteHeader,
  ComposerQuoteText,
  ComposerSentence,
  ComposerSentencePart,
  composerPlatformColors,
};
