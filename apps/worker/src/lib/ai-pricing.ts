// USD per 1M tokens, from https://ai.google.dev/gemini-api/docs/pricing.
// Embedding models are billed as input-only; output is 0 so estimatedCost still
// computes through the same code path.
export const AI_PRICING = {
  "gemini-embedding-001": { input: 0.15, output: 0 },
  "google/gemini-embedding-001": { input: 0.15, output: 0 },
} as const satisfies Record<string, { input: number; output: number }>;
