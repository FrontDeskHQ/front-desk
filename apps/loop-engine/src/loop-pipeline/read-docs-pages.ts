import { z } from "zod";

import { qdrant } from "../lib/qdrant";
import { clip } from "./describe-loop";
import { DOCUMENTATION } from "./find-related";
import type { RelatedWork } from "./find-related";

export interface DocsPage {
  text: string;
  title: string;
  url: string;
}

/** Pages are about 4,000 characters. This only cuts very long ones. */
const MAX_PAGE_CHARS = 30_000;
const CHUNKS_PER_READ = 1000;
/**
 * Parts of one long section repeat up to 200 characters of the part before, less
 * the spaces trimmed off. Anything much shorter is a coincidence.
 */
const MAX_OVERLAP = 200;
const MIN_OVERLAP = 100;

const chunkSchema = z.object({
  chunkIndex: z.number(),
  chunkText: z.string(),
  pageUrl: z.string(),
});

const readChunks = async (
  pageUrls: string[],
  organizationId: string
): Promise<z.infer<typeof chunkSchema>[]> => {
  const chunks: z.infer<typeof chunkSchema>[] = [];
  let offset: Awaited<ReturnType<typeof qdrant.scroll>>["next_page_offset"];
  do {
    const { next_page_offset: next, points } = await qdrant.scroll(
      DOCUMENTATION,
      {
        filter: {
          must: [
            { key: "organizationId", match: { value: organizationId } },
            { key: "pageUrl", match: { any: pageUrls } },
          ],
        },
        limit: CHUNKS_PER_READ,
        offset,
        with_payload: true,
      }
    );
    chunks.push(...points.map(({ payload }) => chunkSchema.parse(payload)));
    offset = next;
  } while (offset);
  return chunks.toSorted((a, b) => a.chunkIndex - b.chunkIndex);
};

/** Puts two parts of a page together without the text they share. */
const joinParts = (page: string, part: string): string => {
  for (let length = MAX_OVERLAP; length >= MIN_OVERLAP; length -= 1) {
    if (part.length >= length && page.endsWith(part.slice(0, length))) {
      return page + part.slice(length);
    }
  }
  return page ? `${page}\n\n${part}` : part;
};

/**
 * The full text of pages that search found, from the parts it is indexed in. A
 * page that was removed meanwhile is left out.
 */
export const readDocsPages = async (
  pages: RelatedWork["docs"],
  { organizationId }: { organizationId: string }
): Promise<DocsPage[]> => {
  if (pages.length === 0) {
    return [];
  }
  const chunks = await readChunks(
    pages.map(({ url }) => url),
    organizationId
  );
  return pages.flatMap(({ title, url }) => {
    const text = chunks
      .filter(({ pageUrl }) => pageUrl === url)
      .map(({ chunkText }) => chunkText)
      .reduce(joinParts, "");
    return text ? [{ text: clip(text, MAX_PAGE_CHARS), title, url }] : [];
  });
};
