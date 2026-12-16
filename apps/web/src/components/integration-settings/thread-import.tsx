import { useLiveQuery } from "@live-state/sync/client";
import { useMutation } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import {
  THREAD_IMPORT_LIMIT,
  THREAD_IMPORT_WINDOW_MONTHS,
} from "@workspace/schemas/integration/shared";
import type { ThreadImportStatus } from "@workspace/schemas/integration/shared";
import {
  channelsAwaitingImport,
  selectedSupportChannels,
} from "@workspace/schemas/integration/support-channels";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent } from "@workspace/ui/components/card";
import { getErrorMessage } from "api/errors";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";

import { fetchClient, query } from "~/lib/live-state";

const pluralThreads = (count: number) =>
  `${count} ${count === 1 ? "thread" : "threads"}`;

export const describeThreadImport = (
  status: ThreadImportStatus | null
): { label: string; detail?: string; running: boolean } => {
  if (!status) {
    return { label: "Not started", running: false };
  }
  switch (status.state) {
    case "finding": {
      return { label: "Finding threads", running: true };
    }
    case "importing": {
      return {
        // The run can't know how many eligible threads exist without reading
        // all of history, so M is the most it can import (what's left of the
        // workspace limit).
        label:
          status.total === null
            ? `Importing ${status.imported}`
            : `Importing ${status.imported} of up to ${status.total}`,
        running: true,
      };
    }
    case "done": {
      if (status.exhausted) {
        return {
          detail: `${pluralThreads(status.imported)} imported${status.failed > 0 ? `, ${status.failed} failed` : ""}. This workspace has imported its limit of ${THREAD_IMPORT_LIMIT.toLocaleString("en-US")} threads.`,
          label: "Import limit reached",
          running: false,
        };
      }
      if (status.failed > 0) {
        return {
          detail: `${pluralThreads(status.imported)} imported, ${status.failed} failed. Import again to retry.`,
          label: "Partial result",
          running: false,
        };
      }
      if (status.imported === 0) {
        return {
          detail: "New threads will still come in as they happen.",
          label: "No eligible threads found",
          running: false,
        };
      }
      return {
        label: `${pluralThreads(status.imported)} imported`,
        running: false,
      };
    }
    default: {
      const unknown: never = status;
      throw new Error(`Unknown import state: ${JSON.stringify(unknown)}`);
    }
  }
};

const channelList = (channels: { name: string }[]) =>
  channels.map((c) => `#${c.name}`).join(", ");

const workspaceRoute = getRouteApi("/app/_workspace");

/**
 * Offers an import for the support channels still awaiting one, so a newly
 * connected channel ends on "bring in its history" without a trip to the
 * Import threads page. Once every selected channel is covered, shows the
 * latest run instead. Only owners can start an import.
 */
export function ThreadImportOffer({
  integration,
}: {
  integration: {
    id: string;
    organizationId: string;
    type: string;
    configStr: string | null;
  };
}) {
  const { organizationUsers } = workspaceRoute.useRouteContext();
  const isOwner = organizationUsers.some(
    (orgUser) =>
      orgUser.organizationId === integration.organizationId &&
      orgUser.role === "owner"
  );
  const runs = useLiveQuery(
    query.threadImportRun
      .where({ integrationId: integration.id })
      .orderBy("createdAt", "desc")
  );
  const startImport = useMutation({
    mutationFn: (channelIds: string[]) =>
      fetchClient.mutate.integration.importThreads({
        channelIds,
        integrationId: integration.id,
      }),
    onError: (error) =>
      toast.error(getErrorMessage(error, "Couldn't start the import.")),
    onSuccess: (result) => {
      if (result.outcome === "running") {
        toast.info(
          "An import from this source is already running. Try again when it finishes."
        );
      }
    },
  });

  const channels =
    selectedSupportChannels(integration.type, integration.configStr) ?? [];
  if (!isOwner || channels.length === 0 || runs === undefined) {
    return null;
  }

  const pending = channelsAwaitingImport(channels, runs);
  // A run still going wins over a newer row: a lost "already running" race
  // leaves a failed row behind that never ran.
  const latest =
    runs.find((run) => describeThreadImport(run.status).running) ?? runs[0];
  const latestStatus = latest ? describeThreadImport(latest.status) : null;

  return (
    <Card className="bg-muted/30">
      <CardContent className="flex-row gap-8 items-center justify-between">
        {pending.length > 0 ? (
          <>
            <div className="flex flex-col">
              <div>Import past threads from {channelList(pending)}?</div>
              <div className="text-muted-foreground">
                Brings in threads from the last {THREAD_IMPORT_WINDOW_MONTHS}{" "}
                months, up to {THREAD_IMPORT_LIMIT.toLocaleString("en-US")}{" "}
                threads per workspace.
              </div>
            </div>
            <Button
              className="shrink-0"
              disabled={startImport.isPending || latestStatus?.running}
              onClick={() => startImport.mutate(pending.map((c) => c.id))}
            >
              Import threads
            </Button>
          </>
        ) : (
          <>
            <div className="flex flex-col">
              <div>Import threads</div>
              <div className="text-muted-foreground">
                {latestStatus?.detail ?? latestStatus?.label}
              </div>
            </div>
            <Link
              className="flex shrink-0 items-center gap-1 text-sm hover:underline"
              to="/app/settings/organization/import"
            >
              Go to Import threads <ArrowRight className="size-3.5" />
            </Link>
          </>
        )}
      </CardContent>
    </Card>
  );
}
