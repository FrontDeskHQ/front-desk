import type {
  LoopBlocker,
  LoopRecordChange,
  LoopResolution,
} from "@workspace/schemas/loops";

import { customerOfConcern, firstName } from "./feed-loop";
import type { FeedLoop } from "./feed-loop";

/** One change, as "The Agent <past>" and "You decided not to <infinitive>". */
interface ChangeWords {
  infinitive: string;
  past: string;
}

const RESOLUTIONS: Record<LoopResolution, ChangeWords> = {
  answered: {
    infinitive: "mark it as answered",
    past: "marked it as answered",
  },
  declined: {
    infinitive: "mark it as something you won't do",
    past: "marked it as something you won't do",
  },
  delivered: { infinitive: "mark it as done", past: "marked it as done" },
  unresolved: { infinitive: "open it again", past: "opened it again" },
  went_quiet: {
    infinitive: "close it, because they stopped replying",
    past: "closed it, because they stopped replying",
  },
  withdrawn: {
    infinitive: "close it, because nobody needs it anymore",
    past: "closed it, because nobody needs it anymore",
  },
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

/** How the team would say it. */
export const changeWords = (
  loop: FeedLoop,
  change: LoopRecordChange
): ChangeWords => {
  switch (change.kind) {
    case "set_title": {
      const to = `it to “${change.to}”`;
      return { infinitive: `rename ${to}`, past: `renamed ${to}` };
    }
    case "set_priority": {
      const words = `set the priority to ${change.to}`;
      return { infinitive: words, past: words };
    }
    case "set_resolution": {
      return RESOLUTIONS[change.to];
    }
    case "set_blocker": {
      const what = `that it waits on ${BLOCKERS[change.to]}`;
      return { infinitive: `note ${what}`, past: `noted ${what}` };
    }
    case "add_label": {
      const label = `the label “${change.label.name}”`;
      return { infinitive: `add ${label}`, past: `added ${label}` };
    }
    case "remove_label": {
      const label = `the label “${change.label.name}”`;
      return { infinitive: `remove ${label}`, past: `removed ${label}` };
    }
    case "mark_owed": {
      const what = `that ${customerName(loop, change.concernId)} is owed an update`;
      return { infinitive: `note ${what}`, past: `noted ${what}` };
    }
    default: {
      return change satisfies never;
    }
  }
};
