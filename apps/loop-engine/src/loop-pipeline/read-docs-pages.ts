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
/** Parts read at once, far more than five pages of that length have. */
const MAX_CHUNKS = 1000;

const chunkSchema = z.object({
  chunkIndex: z.number(),
  chunkText: z.string(),
  pageUrl: z.string(),
});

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
  const { points } = await qdrant.scroll(DOCUMENTATION, {
    filter: {
      must: [
        { key: "organizationId", match: { value: organizationId } },
        { key: "pageUrl", match: { any: pages.map(({ url }) => url) } },
      ],
    },
    limit: MAX_CHUNKS,
    with_payload: true,
  });
  const chunks = points
    .map(({ payload }) => chunkSchema.parse(payload))
    .toSorted((a, b) => a.chunkIndex - b.chunkIndex);
  return pages.flatMap(({ title, url }) => {
    const text = chunks
      .filter(({ pageUrl }) => pageUrl === url)
      .map(({ chunkText }) => chunkText)
      .join("\n\n");
    return text ? [{ text: clip(text, MAX_PAGE_CHARS), title, url }] : [];
  });
};
