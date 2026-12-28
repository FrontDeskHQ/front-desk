import { z } from "zod";

import { embedGists } from "../lib/model";
import { qdrant } from "../lib/qdrant";
import type { Loop } from "./describe-loop";

/** Filled by apps/worker, one point per issue, pull request or part of a page. */
export const DOCUMENTATION = "documentation-v1";
const ISSUES = "issues-v1";
const PULL_REQUESTS = "prs-v2";

const LIMIT = 5;
/** Hits are parts of a page, and one long page could take every place. */
const CHUNKS_PER_PAGE = 5;
/** The embedding model reads about 2,000 tokens. */
const MAX_QUERY_CHARS = 6000;
/**
 * Cosine floor for issues and pull requests. The worker embeds those with a
 * task type our gateway doesn't take, so even the same text only scores 0.8.
 * Measured on real issues: the right one scored 0.67 to 0.80, others up to 0.66.
 */
const MIN_SCORE = 0.67;

const docSchema = z.object({
  chunkText: z.string(),
  pageTitle: z.string(),
  pageUrl: z.string(),
});
const pullRequestSchema = z.object({
  externalKey: z.string(),
  title: z.string(),
  url: z.string(),
});
const issueSchema = pullRequestSchema.extend({ state: z.string() });

export interface RelatedWork {
  docs: { excerpt: string; title: string; url: string }[];
  issues: z.infer<typeof issueSchema>[];
  pullRequests: z.infer<typeof pullRequestSchema>[];
}

/**
 * The read hints of a loop: documentation, issues and pull requests that may be
 * about the same thing. Leads to look at, never links.
 */
export const findRelated = async (loop: Loop): Promise<RelatedWork> => {
  const text = [loop.title, ...loop.concerns.map(({ gist }) => gist)]
    .join("\n")
    .slice(0, MAX_QUERY_CHARS);
  const [query] = await embedGists([{ gist: text }]);
  if (!query) {
    throw new Error("The loop has no text to search with");
  }
  const { vector } = query;
  const inWorkspace = {
    key: "organizationId",
    match: { value: loop.organizationId },
  };
  const alreadyLinked = loop.linkedWork.map(({ externalKey }) => ({
    key: "externalKey",
    match: { value: externalKey },
  }));

  const chunkLimit = LIMIT * CHUNKS_PER_PAGE;
  const [chunks, issues, pullRequests] = await Promise.all([
    // By meaning and by words together, for exact names and error codes.
    qdrant.query(DOCUMENTATION, {
      filter: { must: [inWorkspace] },
      limit: chunkLimit,
      prefetch: [
        { limit: chunkLimit, query: vector, using: "dense" },
        {
          limit: chunkLimit,
          query: { model: "qdrant/bm25", text },
          using: "bm25",
        },
      ],
      query: { fusion: "rrf" },
      with_payload: true,
    }),
    qdrant.query(ISSUES, {
      filter: { must: [inWorkspace], must_not: alreadyLinked },
      limit: LIMIT,
      query: vector,
      score_threshold: MIN_SCORE,
      with_payload: true,
    }),
    qdrant.query(PULL_REQUESTS, {
      filter: {
        // Open and not a draft.
        must: [inWorkspace, { key: "eligible", match: { value: true } }],
        must_not: alreadyLinked,
      },
      limit: LIMIT,
      query: vector,
      score_threshold: MIN_SCORE,
      with_payload: true,
    }),
  ]);

  // Best chunk first, so the first one of a page is the one to show.
  const pages = new Map<string, RelatedWork["docs"][number]>();
  for (const { payload } of chunks.points) {
    const { chunkText, pageTitle, pageUrl } = docSchema.parse(payload);
    if (!pages.has(pageUrl)) {
      pages.set(pageUrl, {
        excerpt: chunkText,
        title: pageTitle,
        url: pageUrl,
      });
    }
  }
  return {
    docs: [...pages.values()].slice(0, LIMIT),
    issues: issues.points.map(({ payload }) => issueSchema.parse(payload)),
    pullRequests: pullRequests.points.map(({ payload }) =>
      pullRequestSchema.parse(payload)
    ),
  };
};
