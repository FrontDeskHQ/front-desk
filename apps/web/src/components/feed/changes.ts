import type {
  LoopBlocker,
  LoopRecordChange,
  LoopResolution,
} from "@workspace/schemas/loops";

import { customerOfConcern, firstName } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";

const RESOLUTIONS: Record<LoopResolution, string> = {
  answered: "marked it as answered",
  declined: "marked it as something you won't do",
  delivered: "marked it as done",
  unresolved: "opened it again",
  went_quiet: "closed it, because they stopped replying",
  withdrawn: "closed it, because nobody needs it anymore",
};

const BLOCKERS: Record<LoopBlocker, string> = {
  customer: "the customer",
  engineering: "engineering",
  us: "your team",
};

export const customerName = (loop: FeedLoop, concernId: string): string => {
  const customer = customerOfConcern(loop, concernId);
  return customer ? firstName(customer.name) : "the customer";
};

/** One change, as in "The Agent <changed it>". */
export const changeWords = (
  loop: FeedLoop,
  change: LoopRecordChange
): string => {
  switch (change.kind) {
    case "set_title": {
      return `renamed it to “${change.to}”`;
    }
    case "set_priority": {
      return `set the priority to ${change.to}`;
    }
    case "set_resolution": {
      return RESOLUTIONS[change.to];
    }
    case "set_blocker": {
      return `noted that it waits on ${BLOCKERS[change.to]}`;
    }
    case "add_label": {
      return `added the label “${change.label.name}”`;
    }
    case "remove_label": {
      return `removed the label “${change.label.name}”`;
    }
    case "mark_owed": {
      return `noted that ${customerName(loop, change.concernId)} is owed an update`;
    }
    default: {
      return change satisfies never;
    }
  }
};
