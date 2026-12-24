import { ActionButton } from "@workspace/ui/components/button";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import { ArrowRightIcon, ReplyIcon } from "lucide-react";

interface ToolbarActionsProps {
  isReplying: boolean;
  onToggleReply: () => void;
  onNext: () => void;
}

export const ToolbarActions = ({
  isReplying,
  onToggleReply,
  onNext,
}: ToolbarActionsProps) => (
  <TooltipProvider>
    <div data-slot="toolbar-actions" className="flex gap-2.5 mx-auto">
      <ActionButton
        variant="outline"
        className={cn(
          "bg-background-tertiary dark:bg-background-tertiary",
          isReplying && "dark:bg-input/45"
        )}
        onClick={onToggleReply}
        size="lg"
        tooltip="Start a new reply"
        keybind="r"
      >
        <ReplyIcon />
        Reply
      </ActionButton>
      <ActionButton
        variant="outline"
        className="bg-background-tertiary dark:bg-background-tertiary"
        size="lg"
        tooltip="Navigate to the next thread"
        keybind="j"
        onClick={onNext}
      >
        <ArrowRightIcon />
        Next
      </ActionButton>
    </div>
  </TooltipProvider>
);
