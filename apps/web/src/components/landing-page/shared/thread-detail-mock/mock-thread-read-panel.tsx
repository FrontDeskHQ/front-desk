/* The Agent's suggestion panel shown on the marketing thread. Its app
 * counterpart was removed with the thread read (FRO-237).
 * reuse: ActionButton, RichMarkdown, MockActionRow
 * state: a suggestion proposing a reply, draft open
 * marketing: inert — no handlers; Brain/Dismiss/Send are decorative
 */

import { ActionButton } from "@workspace/ui/components/button";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import { Brain } from "lucide-react";

import { RichMarkdown } from "~/components/markdown/rich-markdown";

import { MockActionRow } from "../signals-mock";

export interface MockThreadReadPanelProps {
  summary: string;
  recommendation?: string;
  draft: string;
}

export function MockThreadReadPanel({
  summary,
  recommendation,
  draft,
}: MockThreadReadPanelProps) {
  return (
    <TooltipProvider>
      <MockActionRow.Root>
        <MockActionRow.Header>
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <RichMarkdown
                content={summary}
                preset="inline"
                className={
                  recommendation
                    ? "text-foreground-secondary"
                    : "text-foreground-primary"
                }
              />
              {recommendation ? (
                <RichMarkdown
                  content={recommendation}
                  preset="inline"
                  className="text-foreground-primary"
                />
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <ActionButton size="sm" variant="ghost" tabIndex={-1} aria-hidden>
                <Brain className="size-3.5" />
              </ActionButton>
              <MockActionRow.Dismiss label="Close" />
            </div>
          </div>
        </MockActionRow.Header>
        <MockActionRow.ReplyDraft>
          <div className="max-h-52 min-h-0 overflow-y-auto text-sm pb-2">
            <RichMarkdown content={draft} />
          </div>
        </MockActionRow.ReplyDraft>
        <MockActionRow.Actions>
          <div className="mr-auto">
            <MockActionRow.Meta>just now</MockActionRow.Meta>
          </div>
          <ActionButton size="sm" variant="ghost" tabIndex={-1}>
            Dismiss
          </ActionButton>
          <ActionButton size="sm" variant="ghost" tabIndex={-1}>
            Cancel
          </ActionButton>
          <ActionButton size="sm" variant="primary" tabIndex={-1}>
            Send
          </ActionButton>
        </MockActionRow.Actions>
      </MockActionRow.Root>
    </TooltipProvider>
  );
}
