import { z } from "zod";

import { enqueueRepoBackfill } from "./queue";

/** A handled response: an HTTP status plus the JSON body to return. */
export interface GithubDeveloperActionResult {
  body: unknown;
  status: number;
}

export type GithubDeveloperActionHandler = (
  config: string,
  payload: unknown
) => Promise<GithubDeveloperActionResult>;

interface GithubRepo {
  fullName: string;
  name: string;
  owner: string;
}

interface GithubConfig {
  installationId: number;
  repos: GithubRepo[];
}

export interface GithubDeveloperActionDependencies {
  enqueueRepoBackfill: typeof enqueueRepoBackfill;
}

const githubRepoSchema = z
  .object({
    fullName: z.string().min(1),
    name: z.string().regex(/^[^/]+$/),
    owner: z.string().regex(/^[^/]+$/),
  })
  .refine(({ fullName, name, owner }) => fullName === `${owner}/${name}`, {
    message: "fullName must match owner/name",
  });

const githubConfigSchema = z.object({
  installationId: z.coerce.number().int().positive(),
  repos: z.array(githubRepoSchema).default([]),
});

const repositoryBackfillPayloadSchema = z
  .object({
    allRepositories: z.boolean(),
    organizationId: z.string().min(1),
    repositories: z.array(z.string().min(1)),
  })
  .strict()
  .refine(
    ({ allRepositories, repositories }) =>
      !allRepositories || repositories.length === 0,
    { message: "repositories must be empty when allRepositories is true" }
  );

const result = (
  status: number,
  error: string
): GithubDeveloperActionResult => ({ body: { error }, status });

const parseConfig = (rawConfig: string): GithubConfig | null => {
  try {
    const parsed = githubConfigSchema.safeParse(JSON.parse(rawConfig));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const logAction = (event: Record<string, unknown>): void => {
  console.info(JSON.stringify(event));
};

const logFailure = (event: Record<string, unknown>): void => {
  console.error(JSON.stringify(event));
};

const backfillRepositories = async (
  rawConfig: string,
  rawPayload: unknown,
  dependencies: GithubDeveloperActionDependencies
): Promise<GithubDeveloperActionResult> => {
  const config = parseConfig(rawConfig);
  if (!config) {
    return result(400, "INVALID_CONFIG");
  }

  const parsedPayload = repositoryBackfillPayloadSchema.safeParse(rawPayload);
  if (!parsedPayload.success) {
    return result(400, "INVALID_SELECTION");
  }

  const { allRepositories, organizationId, repositories } = parsedPayload.data;
  if (!allRepositories && repositories.length === 0) {
    return result(400, "NO_REPOSITORIES_SELECTED");
  }

  const configuredRepos = new Map(
    config.repos.map((repo) => [repo.fullName, repo])
  );
  const selectedRepos = allRepositories
    ? [...configuredRepos.values()]
    : [...new Set(repositories)].map((fullName) =>
        configuredRepos.get(fullName)
      );

  if (selectedRepos.some((repo) => !repo)) {
    return result(400, "REPOSITORY_NOT_CONNECTED");
  }

  const repos = selectedRepos.filter((repo): repo is GithubRepo =>
    Boolean(repo)
  );
  if (repos.length === 0) {
    return result(400, "NO_REPOSITORIES_CONFIGURED");
  }

  const enqueueResults = await Promise.allSettled(
    repos.map((repo) =>
      dependencies.enqueueRepoBackfill({
        fullName: repo.fullName,
        installationId: config.installationId,
        organizationId,
        owner: repo.owner,
        repo: repo.name,
      })
    )
  );
  const jobIds = enqueueResults.flatMap((enqueueResult) =>
    enqueueResult.status === "fulfilled" ? [enqueueResult.value] : []
  );
  const rejectedCount = enqueueResults.length - jobIds.length;
  const target = allRepositories ? "all" : "selected";

  if (rejectedCount > 0) {
    logFailure({
      action: "repository_backfill",
      event:
        jobIds.length === 0
          ? "developer_action.execution_failed"
          : "developer_action.partial_failure",
      jobIds,
      organizationId,
      rejectedCount,
      target,
    });
    if (jobIds.length === 0) {
      return result(500, "ACTION_FAILED");
    }

    return {
      body: { accepted: true, jobIds, partial: true, target },
      status: 207,
    };
  }

  logAction({
    action: "repository_backfill",
    event: "developer_action.accepted",
    jobIds,
    organizationId,
    target,
  });

  return {
    body: { accepted: true, jobIds, target },
    status: 202,
  };
};

const defaultDependencies: GithubDeveloperActionDependencies = {
  enqueueRepoBackfill,
};

/** Build the private GitHub developer-action dispatch map. */
export const createGithubDeveloperActionHandlers = (
  overrides: Partial<GithubDeveloperActionDependencies> = {}
): Readonly<Record<string, GithubDeveloperActionHandler>> => {
  const dependencies = { ...defaultDependencies, ...overrides };
  return {
    repository_backfill: (config, payload) =>
      backfillRepositories(config, payload, dependencies),
  };
};
