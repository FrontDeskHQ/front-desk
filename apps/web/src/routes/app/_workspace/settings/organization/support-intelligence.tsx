import { useLiveQuery } from "@live-state/sync/client";
import { createFileRoute } from "@tanstack/react-router";
import { readActionAutonomy } from "@workspace/schemas/organization";
import { ACTION_KINDS } from "@workspace/schemas/signals";
import type { ActionKind, AutonomyLevel } from "@workspace/schemas/signals";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@workspace/ui/components/segmented-control";
import { useAtomValue } from "jotai/react";
import { useEffect, useMemo, useState } from "react";

import { activeOrganizationAtom } from "~/lib/atoms";
import { mutate, query } from "~/lib/live-state";
import { seo } from "~/utils/seo";

export const Route = createFileRoute(
  "/app/_workspace/settings/organization/support-intelligence"
)({
  component: RouteComponent,
  staticData: {
    breadcrumb: "Support Intelligence",
  },
  head: () => ({
    meta: [
      ...seo({
        title: "Support Intelligence Settings - FrontDesk",
        description: "Configure your Support Intelligence Agent",
      }),
    ],
  }),
});

function RouteComponent() {
  const currentOrg = useAtomValue(activeOrganizationAtom);
  const org = useLiveQuery(query.organization.first({ id: currentOrg?.id }));

  const { user } = Route.useRouteContext();
  const isUserOwner =
    useLiveQuery(
      query.organizationUser.first({
        organizationId: currentOrg?.id,
        userId: user.id,
      })
    )?.role === "owner";

  if (!org) {
    return null;
  }

  return (
    <div className="p-4 flex flex-col gap-8 w-full">
      <AutomationCard
        organizationId={currentOrg?.id}
        settings={org.settings}
        isUserOwner={isUserOwner}
      />
    </div>
  );
}

const AUTONOMY_LEVELS: AutonomyLevel[] = ["off", "suggest", "auto"];

interface AutonomyCopy {
  /** Mode-neutral row title, keyed on the Action vocabulary. */
  label: string;
  /**
   * What the action does, in one sentence and mode-neutral. What each level
   * does with it is said once, in {@link AUTONOMY_LEVEL_COPY}, so a row never
   * has to re-explain the ladder.
   */
  description: string;
}

/**
 * The ladder, explained once above the rows. Every per-action caveat that used
 * to live in a row is a restatement of one of these three, and the evidence
 * rule in `auto` is the honest general form of every kind's action gate.
 */
const AUTONOMY_LEVEL_COPY: Record<AutonomyLevel, string> = {
  auto: "The Agent acts on its own when it has evidence behind it. Anything less certain still arrives as a suggestion.",
  off: "The Agent leaves the action alone. Nothing is proposed and nothing runs.",
  suggest:
    "The Agent proposes the action and waits. Nothing happens until someone on your team accepts it.",
};

const AUTONOMY_COPY: Record<ActionKind, AutonomyCopy> = {
  create_issue: {
    description:
      "Files a new issue in your connected tracker. Not active yet: the Agent doesn't file issues for now.",
    label: "Filing issues",
  },
  reply: {
    description:
      "Writes to your customers. On auto, only what your docs back is sent without you.",
    label: "Replying",
  },
};

/**
 * Mode-neutral autonomy settings for Support Intelligence actions.
 */
function AutomationCard({
  organizationId,
  settings,
  isUserOwner,
}: {
  organizationId: string | undefined;
  settings: unknown;
  isUserOwner: boolean;
}) {
  const initial = useMemo(() => readActionAutonomy(settings), [settings]);

  const [pending, setPending] = useState<
    Partial<Record<ActionKind, AutonomyLevel>>
  >({});

  const dirty = Object.keys(pending).length > 0;

  useEffect(() => {
    setPending((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [actionKind, level] of Object.entries(prev) as [
        ActionKind,
        AutonomyLevel,
      ][]) {
        if (initial[actionKind] === level) {
          delete next[actionKind];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [initial]);

  const handleChange = (actionKind: ActionKind, level: AutonomyLevel) => {
    setPending((prev) => {
      const next = { ...prev };
      if (initial[actionKind] === level) {
        const { [actionKind]: _removed, ...rest } = next;
        return rest;
      }
      next[actionKind] = level;
      return next;
    });
  };

  const handleSave = () => {
    if (!organizationId || Object.keys(pending).length === 0) {
      return;
    }
    mutate.organization.setActionAutonomy({
      changes: pending,
      organizationId,
    });
  };

  const valueFor = (k: ActionKind): AutonomyLevel => pending[k] ?? initial[k];

  return (
    <div className="flex flex-col gap-4 w-full">
      <h2 className="text-base">Automation</h2>
      <Card className="bg-[#27272A]/30">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-medium">Action autonomy</span>
            <span className="text-sm text-muted-foreground">
              Choose how far the Agent may go with what leaves your team. It
              keeps titles, labels, priorities and what is resolved up to date
              by itself, and you can undo that.
            </span>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-3">
            {AUTONOMY_LEVELS.map((lvl) => (
              <div
                key={lvl}
                className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/30 p-3.5"
              >
                <span className="font-medium text-foreground text-xs capitalize">
                  {lvl}
                </span>
                <span className="text-muted-foreground text-xs leading-relaxed">
                  {AUTONOMY_LEVEL_COPY[lvl]}
                </span>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-6">
            {ACTION_KINDS.map((t) => {
              const current = valueFor(t);
              const copy = AUTONOMY_COPY[t];
              return (
                <div key={t} className="flex items-start justify-between gap-8">
                  <div className="flex flex-col gap-1">
                    <span className="text-foreground text-sm">
                      {copy.label}
                    </span>
                    <span className="text-muted-foreground text-xs leading-relaxed">
                      {copy.description}
                    </span>
                  </div>
                  <SegmentedControl
                    value={current}
                    onValueChange={(next) =>
                      handleChange(t, next as AutonomyLevel)
                    }
                    disabled={!isUserOwner}
                    className="shrink-0"
                  >
                    {AUTONOMY_LEVELS.map((lvl) => (
                      <SegmentedControlItem
                        key={lvl}
                        value={lvl}
                        disabled={!isUserOwner}
                        aria-label={`${copy.label} ${lvl}`}
                        className="capitalize"
                      >
                        {lvl}
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
      {isUserOwner && (
        <div className="flex justify-end">
          <Button type="button" disabled={!dirty} onClick={handleSave}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
