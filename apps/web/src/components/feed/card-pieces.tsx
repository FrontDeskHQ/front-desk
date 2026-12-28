/** Pieces the card views share. */

import { Avatar } from "@workspace/ui/components/avatar";

import { customersOf } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";

/** One customer → avatar. Several → nothing: no face stands in for a group. */
export function LoopMark({ loop }: { loop: FeedLoop }) {
  const [customer, ...others] = customersOf(loop);
  return customer && others.length === 0 ? (
    <Avatar variant="user" size="md" fallback={customer.name} />
  ) : null;
}

export const PILL =
  "flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border bg-background-tertiary px-2 text-xs text-foreground-primary";
