/* Card chrome for the marketing signal mocks. The app's own card that these
 * were forked from is gone (FRO-237), so the mocks own it now.
 */

import { ActionButton } from "@workspace/ui/components/button";
import { PenLineIcon, X } from "lucide-react";
import type { ReactNode } from "react";

function Root({ children }: { children: ReactNode }) {
  return (
    <div className="bg-background-tertiary flex flex-col overflow-clip rounded-md border">
      {children}
    </div>
  );
}

function Header({ children }: { children: ReactNode }) {
  return (
    <div className="bg-background-secondary relative flex flex-col gap-2 border-b px-3 py-3 rounded-md">
      {children}
    </div>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return (
    <span className="whitespace-nowrap text-foreground-secondary text-xs font-normal">
      {children}
    </span>
  );
}

function ReplyDraft({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-2 px-3 pt-2 pb-0">
      <div className="flex items-center gap-1.5 text-xs text-foreground-secondary mt-1">
        <PenLineIcon className="size-3.5 shrink-0" />
        <span>Reply draft</span>
      </div>
      {children}
    </div>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-end gap-2 px-3 py-2">
      {children}
    </div>
  );
}

function TopActions({ children }: { children: ReactNode }) {
  return (
    <div className="absolute top-2 right-2 flex items-center gap-0.5">
      {children}
    </div>
  );
}

function Dismiss({ label }: { label: string }) {
  return (
    <ActionButton aria-label={label} size="sm" variant="ghost" tooltip={label}>
      <X className="size-3.5" />
    </ActionButton>
  );
}

export const MockActionRow = {
  Actions,
  Dismiss,
  Header,
  Meta,
  ReplyDraft,
  Root,
  TopActions,
};
