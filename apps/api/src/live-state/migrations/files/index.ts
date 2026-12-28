import type { Migration } from "../types";
import m001 from "./001_backfill_thread_short_id";
import m002 from "./002_seed_autonomy_settings";
import m003 from "./003_backfill_subscription_plan_to_settings";
import m004 from "./004_backfill_external_entity_addressing";
import m005 from "./005_merge_closed_into_done";
import m006 from "./006_drop_message_marked_as_answer";
import m007 from "./007_drop_custom_instructions_and_agent_chat";
import m008 from "./008_drop_thread_status_and_read";
import m009 from "./009_drop_thread_labels_and_priority";
import m010 from "./010_drop_thread_assignee";
import m011 from "./011_drop_internal_action_autonomy";

export const migrations: Migration[] = [
  m001,
  m002,
  m003,
  m004,
  m005,
  m006,
  m007,
  m008,
  m009,
  m010,
  m011,
];
