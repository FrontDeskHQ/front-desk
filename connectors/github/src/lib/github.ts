import { App } from "octokit";
import { z } from "zod";

import { getGitHubConfig } from "../utils";
import type {
  GitHubIssueOutcomeNode,
  GitHubPullRequestOutcomeNode,
} from "./outcome";

const config = getGitHubConfig();

export const issueOutcomeNodeSchema: z.ZodType<GitHubIssueOutcomeNode> = z.lazy(
  () =>
    z.object({
      body: z.string().nullable(),
      databaseId: z.number().nullable(),
      duplicateOf: issueOutcomeNodeSchema.nullish(),
      number: z.number(),
      repository: z.object({ nameWithOwner: z.string() }),
      state: z.enum(["OPEN", "CLOSED"]),
      stateReason: z
        .enum(["COMPLETED", "NOT_PLANNED", "DUPLICATE", "REOPENED"])
        .nullable(),
      title: z.string(),
      url: z.string(),
    })
);

export const pullRequestOutcomeNodeSchema: z.ZodType<GitHubPullRequestOutcomeNode> =
  z.object({
    body: z.string().nullable(),
    merged: z.boolean(),
    number: z.number(),
    repository: z.object({ nameWithOwner: z.string() }),
    state: z.enum(["OPEN", "CLOSED", "MERGED"]),
    title: z.string(),
    url: z.string(),
  });

export const app = new App({
  appId: config.appId,
  oauth: {
    clientId: config.clientId,
    clientSecret: config.clientSecret,
  },
  privateKey: config.privateKey,
  webhooks: { secret: config.webhookSecret },
});

export const getOctokit = async (installationId: number) =>
  await app.getInstallationOctokit(installationId);

export const fetchIssues = async (
  installationId: number,
  owner: string,
  repo: string,
  state: "open" | "closed" | "all" = "open"
) => {
  try {
    const octokit = await getOctokit(installationId);
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/issues", {
      headers: {
        "X-GitHub-Api-Version": "2022-11-28",
      },
      owner,
      per_page: 100,
      repo,
      state,
    });

    return data.filter((issue) => !issue.pull_request);
  } catch (error) {
    console.error(`Error fetching issues:`, error);
    throw error;
  }
};

export const createIssue = async (
  installationId: number,
  owner: string,
  repo: string,
  title: string,
  body: string
) => {
  try {
    const octokit = await getOctokit(installationId);
    const { data } = await octokit.request(
      "POST /repos/{owner}/{repo}/issues",
      {
        body,
        headers: {
          "X-GitHub-Api-Version": "2022-11-28",
        },
        owner,
        repo,
        title,
      }
    );
    return data;
  } catch (error) {
    console.error(`Error creating issue:`, error);
    throw error;
  }
};

/**
 * Post a comment on an issue or pull request. GitHub models PR comments through
 * the issues comments endpoint, so this covers both.
 */
export const addComment = async (
  installationId: number,
  owner: string,
  repo: string,
  issueNumber: number,
  body: string
) => {
  try {
    const octokit = await getOctokit(installationId);
    const { data } = await octokit.request(
      "POST /repos/{owner}/{repo}/issues/{issue_number}/comments",
      {
        body,
        headers: {
          "X-GitHub-Api-Version": "2022-11-28",
        },
        issue_number: issueNumber,
        owner,
        repo,
      }
    );
    return data;
  } catch (error) {
    console.error(`Error adding comment:`, error);
    throw error;
  }
};

export const fetchPullRequests = async (
  installationId: number,
  owner: string,
  repo: string,
  state: "open" | "closed" | "all" = "open"
) => {
  try {
    const octokit = await getOctokit(installationId);
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/pulls", {
      headers: {
        "X-GitHub-Api-Version": "2022-11-28",
      },
      owner,
      per_page: 100,
      repo,
      state,
    });
    return data;
  } catch (error) {
    console.error(`Error fetching pull requests:`, error);
    throw error;
  }
};

export const fetchIssueOutcome = async (
  installationId: number,
  owner: string,
  repo: string,
  issueNumber: number
): Promise<GitHubIssueOutcomeNode> => {
  const octokit = await getOctokit(installationId);
  const raw = await octokit.graphql(
    `query ReadIssueOutcome($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        issue(number: $number) {
          body
          databaseId
          number
          state
          stateReason
          title
          url
          repository { nameWithOwner }
          duplicateOf {
            body
            databaseId
            number
            state
            stateReason
            title
            url
            repository { nameWithOwner }
          }
        }
      }
    }`,
    { number: issueNumber, owner, repo }
  );
  const result = z
    .object({
      repository: z.object({ issue: issueOutcomeNodeSchema.nullable() }),
    })
    .parse(raw);
  if (!result.repository.issue) {
    throw new Error("ISSUE_NOT_FOUND");
  }
  return result.repository.issue;
};

export const fetchPullRequestOutcome = async (
  installationId: number,
  owner: string,
  repo: string,
  pullNumber: number
): Promise<GitHubPullRequestOutcomeNode> => {
  const octokit = await getOctokit(installationId);
  const raw = await octokit.graphql(
    `query ReadPullRequestOutcome($owner: String!, $repo: String!, $number: Int!) {
      repository(owner: $owner, name: $repo) {
        pullRequest(number: $number) {
          body
          merged
          number
          state
          title
          url
          repository { nameWithOwner }
        }
      }
    }`,
    { number: pullNumber, owner, repo }
  );
  const result = z
    .object({
      repository: z.object({
        pullRequest: pullRequestOutcomeNodeSchema.nullable(),
      }),
    })
    .parse(raw);
  if (!result.repository.pullRequest) {
    throw new Error("PULL_REQUEST_NOT_FOUND");
  }
  return result.repository.pullRequest;
};
