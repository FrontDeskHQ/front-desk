"use client";

import { useLiveQuery } from "@live-state/sync/client";
import { useNavigate } from "@tanstack/react-router";
import { githubIntegrationSchema } from "@workspace/schemas/integration/github";
import {
  Archive,
  EyeOff,
  Flag,
  Github,
  ListRestart,
  RefreshCw,
  ScanSearch,
  Terminal,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { useCommand, useCommandPage } from "~/lib/commands/hooks";
import type { Command, CommandPage } from "~/lib/commands/types";
import {
  buildRepositoryBackfillPayload,
  toggleRepositorySelection,
} from "~/lib/developer-tools/github-selection";
import { reflagClient } from "~/lib/feature-flag";
import { fetchClient, query } from "~/lib/live-state";
import { buildThreadParam } from "~/utils/thread";

import { CreateThreadDialog } from "./devtools-menu/create-thread-dialog";
import { duplicateThreadFromParam } from "./devtools-menu/duplicate-thread-command";
import type { DuplicatedThread } from "./devtools-menu/duplicate-thread-command";
import { useThreadRouteRawParam } from "./devtools-menu/thread-route-for-devtools";
import { useReactScanEnabled } from "./react-scan";

const DEVELOPER_SEARCH_GROUP = "Developer";
const DEVELOPER_SEARCH_KEYWORDS = ["developer", "devtools"];
const DEVELOPER_PAGE_SEARCH = {
  searchGroup: DEVELOPER_SEARCH_GROUP,
  searchKeywords: DEVELOPER_SEARCH_KEYWORDS,
  searchable: true,
} as const;
export const DEVELOPER_TOOLS_PAGE_ID = "developer-tools";
const DEVELOPER_THREADS_PAGE_ID = "developer-tools.threads";
const DEVELOPER_GITHUB_PAGE_ID = "developer-tools.github";
const DEVELOPER_GITHUB_BACKFILL_PAGE_ID = "developer-tools.github.backfill";
const DEVELOPER_FLAGS_PAGE_ID = "developer-tools.flags";

interface DeveloperToolsCommandsProps {
  onHideToolbar: (mode: "temporary" | "section") => void;
  onOpenLiveStateLog: () => void;
  organizationId: string;
}

interface GithubRepo {
  fullName: string;
  name: string;
  owner: string;
}

interface FlagState {
  flagKey: string;
  isEnabled: boolean;
}

export const DeveloperToolsCommands = ({
  onHideToolbar,
  onOpenLiveStateLog,
  organizationId,
}: DeveloperToolsCommandsProps) => {
  const navigate = useNavigate();
  const rawThreadParam = useThreadRouteRawParam();
  const [createThreadOpen, setCreateThreadOpen] = useState(false);
  const [reactScanEnabled, setReactScanEnabled] = useReactScanEnabled();
  const [selectedRepositories, setSelectedRepositories] = useState<string[]>(
    []
  );
  const [flags, setFlags] = useState<Record<string, FlagState>>({});
  const [flagsLoading, setFlagsLoading] = useState(import.meta.env.DEV);

  const githubIntegration = useLiveQuery(
    query.integration.first({
      enabled: true,
      organizationId,
      type: "github",
    })
  );

  const githubRepos = useMemo<GithubRepo[]>(() => {
    if (!githubIntegration?.configStr) {
      return [];
    }

    try {
      const parsed = githubIntegrationSchema.safeParse(
        JSON.parse(githubIntegration.configStr)
      );
      if (!parsed.success) {
        return [];
      }

      return [...(parsed.data.repos ?? [])].toSorted((a, b) =>
        a.fullName.localeCompare(b.fullName)
      );
    } catch {
      return [];
    }
  }, [githubIntegration?.configStr]);

  const selectedRepositorySet = useMemo(
    () => new Set(selectedRepositories),
    [selectedRepositories]
  );

  const loadFlags = useCallback(() => {
    if (!import.meta.env.DEV) {
      setFlagsLoading(false);
      return;
    }

    try {
      const flagsState: Record<string, FlagState> = {};
      for (const [flagKey, flag] of Object.entries(reflagClient.getFlags())) {
        flagsState[flagKey] = {
          flagKey,
          isEnabled: flag.isEnabledOverride ?? flag.isEnabled ?? false,
        };
      }
      setFlags(flagsState);
    } catch (error) {
      console.error("Failed to load feature flags:", error);
    } finally {
      setFlagsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return;
    }

    loadFlags();
    const unsubscribeFlagsUpdated = reflagClient.on("flagsUpdated", loadFlags);
    const unsubscribeStateUpdated = reflagClient.on("stateUpdated", loadFlags);

    return () => {
      if (typeof unsubscribeFlagsUpdated === "function") {
        unsubscribeFlagsUpdated();
      }
      if (typeof unsubscribeStateUpdated === "function") {
        unsubscribeStateUpdated();
      }
    };
  }, [loadFlags]);

  useEffect(() => {
    setSelectedRepositories([]);
  }, [organizationId]);

  const invokeGithubAction = useCallback(
    async ({
      action,
      payload,
      successMessage,
    }: {
      action: "repository_backfill";
      payload: Record<string, unknown>;
      successMessage: string;
    }) => {
      try {
        const result = await fetchClient.mutate.developerAction.invoke({
          action,
          connectorType: "github",
          organizationId,
          payload,
        });

        console.info("[Developer tools] GitHub action accepted", {
          action,
          jobIds: result.jobIds,
          organizationId,
          target: result.target,
        });
        toast.success(successMessage);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "unknown";
        console.error("[Developer tools] GitHub action failed", {
          action,
          error: errorMessage,
          organizationId,
        });
        toast.error("GitHub developer action failed");
      }
    },
    [organizationId]
  );

  const handleDuplicateThread = useCallback(() => {
    void duplicateThreadFromParam({
      activeOrganizationId: organizationId,
      onSuccess: (thread: DuplicatedThread) => {
        navigate({
          params: { id: buildThreadParam(thread) },
          to: "/app/threads/$id",
        });
      },
      rawParam: rawThreadParam,
    });
  }, [navigate, organizationId, rawThreadParam]);

  const threadsPage: CommandPage = {
    commands: [
      {
        icon: <Terminal />,
        id: "developer-tools.create-thread",
        keywords: ["new thread"],
        label: "Create thread",
        onSelect: () => setCreateThreadOpen(true),
      },
      {
        disabled: !rawThreadParam,
        icon: <Archive />,
        id: "developer-tools.duplicate-thread",
        keywords: ["clone thread", "copy thread"],
        label: "Duplicate current thread",
        onSelect: handleDuplicateThread,
      },
    ],
    icon: <Terminal />,
    id: DEVELOPER_THREADS_PAGE_ID,
    label: "Threads",
    ...DEVELOPER_PAGE_SEARCH,
  };

  const githubBackfillPage: CommandPage = {
    commands:
      githubRepos.length > 0
        ? [
            {
              disabled: selectedRepositories.length === 0,
              icon: <RefreshCw />,
              id: "developer-tools.github.backfill.selected",
              label: `Run selected backfill (${selectedRepositories.length})`,
              onSelect: () => {
                const payload = buildRepositoryBackfillPayload({
                  allRepositories: false,
                  selectedRepositories,
                });
                if (payload.allRepositories) {
                  return;
                }
                void invokeGithubAction({
                  action: "repository_backfill",
                  payload,
                  successMessage: `Accepted backfill for ${payload.repositories.length} repositor${payload.repositories.length === 1 ? "y" : "ies"}`,
                });
                setSelectedRepositories([]);
              },
            },
            {
              icon: <ListRestart />,
              id: "developer-tools.github.backfill.all",
              label: "Backfill all repositories",
              onSelect: () => {
                void invokeGithubAction({
                  action: "repository_backfill",
                  payload: { allRepositories: true },
                  successMessage: "Accepted backfill for all repositories",
                });
              },
            },
            ...githubRepos.map((repo) => ({
              checked: selectedRepositorySet.has(repo.fullName),
              group: "Select repositories",
              icon: <Github />,
              id: `developer-tools.github.backfill.${repo.fullName}`,
              keywords: ["github", "backfill", repo.owner, repo.name],
              keepOpen: true,
              label: repo.fullName,
              onSelect: () => {
                setSelectedRepositories((current) =>
                  toggleRepositorySelection(current, repo.fullName)
                );
              },
            })),
          ]
        : [
            {
              disabled: true,
              icon: <Github />,
              id: "developer-tools.github.backfill.empty",
              label: "No connected GitHub repositories",
              onSelect: () => undefined,
            },
          ],
    icon: <RefreshCw />,
    id: DEVELOPER_GITHUB_BACKFILL_PAGE_ID,
    label: "Backfill GitHub repositories",
  };

  const githubPage: CommandPage = {
    commands: [
      {
        icon: <RefreshCw />,
        id: "developer-tools.github.backfill",
        keywords: ["repository", "sync"],
        label: "Backfill GitHub repositories...",
        pageId: DEVELOPER_GITHUB_BACKFILL_PAGE_ID,
      },
    ],
    icon: <Github />,
    id: DEVELOPER_GITHUB_PAGE_ID,
    label: "GitHub",
    ...DEVELOPER_PAGE_SEARCH,
  };

  const flagCommands: Command[] = flagsLoading
    ? [
        {
          disabled: true,
          icon: <Flag />,
          id: "developer-tools.flags.loading",
          label: "Loading feature flags...",
          onSelect: () => undefined,
        },
      ]
    : Object.values(flags)
        .toSorted((a, b) => a.flagKey.localeCompare(b.flagKey))
        .map((flag) => ({
          checked: flag.isEnabled,
          icon: <Flag />,
          id: `developer-tools.flags.${flag.flagKey}`,
          keepOpen: true,
          label: flag.flagKey,
          onSelect: () => {
            try {
              reflagClient
                .getFlag(flag.flagKey)
                .setIsEnabledOverride(!flag.isEnabled);
              loadFlags();
            } catch (error) {
              console.error(
                `Failed to toggle feature flag ${flag.flagKey}:`,
                error
              );
              toast.error("Failed to toggle feature flag");
            }
          },
        }));

  const flagsPage: CommandPage = {
    commands:
      flagCommands.length > 0
        ? flagCommands
        : [
            {
              disabled: true,
              icon: <Flag />,
              id: "developer-tools.flags.empty",
              label: "No feature flags available",
              onSelect: () => undefined,
            },
          ],
    icon: <Flag />,
    id: DEVELOPER_FLAGS_PAGE_ID,
    label: "Feature flags (local only)",
  };

  const developerToolsPage: CommandPage = {
    commands: [
      {
        icon: <Terminal />,
        id: "developer-tools.threads",
        keywords: ["thread"],
        label: "Threads...",
        pageId: DEVELOPER_THREADS_PAGE_ID,
      },
      {
        icon: <Github />,
        id: "developer-tools.github",
        keywords: ["github", "pr"],
        label: "GitHub...",
        pageId: DEVELOPER_GITHUB_PAGE_ID,
      },
      ...(import.meta.env.DEV
        ? [
            {
              icon: <Flag />,
              id: "developer-tools.flags",
              keywords: ["reflag", "flag"],
              label: "Feature flags...",
              pageId: DEVELOPER_FLAGS_PAGE_ID,
            } satisfies Command,
          ]
        : []),
      {
        icon: <EyeOff />,
        id: "developer-tools.hide-toolbar",
        keywords: ["toolbar"],
        label: "Hide toolbar temporarily",
        onSelect: () => onHideToolbar("temporary"),
      },
      {
        icon: <EyeOff />,
        id: "developer-tools.hide-toolbar-section",
        keywords: ["toolbar", "section"],
        label: "Hide toolbar for this section",
        onSelect: () => onHideToolbar("section"),
      },
      {
        icon: <ListRestart />,
        id: "developer-tools.live-state-log",
        keywords: ["websocket", "sync"],
        label: "Open live-state log",
        onSelect: onOpenLiveStateLog,
      },
      {
        checked: reactScanEnabled,
        icon: <ScanSearch />,
        id: "developer-tools.react-scan",
        keepOpen: true,
        keywords: ["renders"],
        label: "React Scan",
        onSelect: () => setReactScanEnabled(!reactScanEnabled),
      },
    ],
    icon: <Wrench />,
    id: DEVELOPER_TOOLS_PAGE_ID,
    label: "Developer tools",
    ...DEVELOPER_PAGE_SEARCH,
  };

  useCommandPage(() => threadsPage, [handleDuplicateThread, rawThreadParam]);
  useCommandPage(
    () => githubBackfillPage,
    [
      githubRepos,
      selectedRepositories,
      selectedRepositorySet,
      invokeGithubAction,
    ]
  );
  useCommandPage(() => githubPage, []);
  useCommandPage(() => flagsPage, [flags, flagsLoading, loadFlags]);
  useCommandPage(
    () => developerToolsPage,
    [onHideToolbar, onOpenLiveStateLog, reactScanEnabled]
  );

  useCommand(
    () => ({
      group: "Developer",
      icon: <Wrench />,
      id: "developer-tools.open",
      keywords: ["devtools", "developer", "command k"],
      label: "Developer tools...",
      pageId: DEVELOPER_TOOLS_PAGE_ID,
    }),
    []
  );

  return (
    <CreateThreadDialog
      open={createThreadOpen}
      onOpenChange={setCreateThreadOpen}
    />
  );
};
