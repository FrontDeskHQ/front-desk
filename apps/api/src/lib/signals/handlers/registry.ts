import type { ActionHandlerRegistry } from "../types";
import { applyLabelHandler } from "./apply-label";
import { createIssueHandler } from "./create-issue";
import { linkIssueHandler } from "./link-issue";
import { linkPrHandler } from "./link-pr";
import { replyHandler } from "./reply";

export const createActionHandlerRegistry = (): ActionHandlerRegistry =>
  ({
    apply_label: applyLabelHandler,
    create_issue: createIssueHandler,
    link_issue: linkIssueHandler,
    link_pr: linkPrHandler,
    reply: replyHandler,
  }) as ActionHandlerRegistry;
