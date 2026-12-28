import { createOpenAI } from "@ai-sdk/openai";
import type { OpenAIProvider } from "@ai-sdk/openai";
import { embedMany, generateText, NoObjectGeneratedError, Output } from "ai";
import { z } from "zod";

/** Respan gateway: one key covers every model, embeddings included. */
const RESPAN_BASE_URL = "https://api.respan.ai/api";

/** Apart, so the evals can settle on a different model for each. */
export const READING_MODEL = "deepseek/deepseek-v4-flash";
export const PLACEMENT_MODEL = "deepseek/deepseek-v4-flash";
export const SNAPSHOT_MODEL = "deepseek/deepseek-v4-flash";
export const PROPOSE_MODEL = "deepseek/deepseek-v4-flash";
export const ANSWERS_MODEL = "deepseek/deepseek-v4-flash";
export const DECISION_MODEL = "deepseek/deepseek-v4-flash";
export const REPLY_MODEL = "deepseek/deepseek-v4-flash";
export const CARD_MODEL = "deepseek/deepseek-v4-flash";

const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 3072;

let provider: OpenAIProvider | undefined;

const respan = (): OpenAIProvider => {
  const apiKey = process.env.RESPAN_API_KEY;
  if (!apiKey) {
    // Without this the SDK would fall back to OPENAI_API_KEY.
    throw new Error("RESPAN_API_KEY is required");
  }
  provider ??= createOpenAI({
    apiKey,
    baseURL: RESPAN_BASE_URL,
    name: "respan",
  });
  return provider;
};

const ATTEMPTS = 3;
/** Calls take seconds. A hung one would hold its thread and a worker slot. */
const TIMEOUT_MS = 90_000;

/**
 * Asks a model for an object of this shape. DeepSeek has JSON mode but rejects
 * JSON schemas, so the schema goes in the prompt and the answer is checked here.
 * An answer that doesn't fit is asked for again, with what was wrong with it.
 */
export const generateObject = async <T>({
  model,
  prompt,
  schema,
  system,
}: {
  model: string;
  prompt: string;
  schema: z.ZodType<T>;
  system: string;
}): Promise<T> => {
  const format = `Answer with one JSON object that matches this schema:\n${JSON.stringify(z.toJSONSchema(schema))}`;
  let problem = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const { output } = await generateText({
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        model: respan().chat(model),
        output: Output.json(),
        prompt: [
          prompt,
          format,
          ...(problem
            ? [`Your last answer was refused. Fix this:\n${problem}`]
            : []),
        ].join("\n\n"),
        system,
      });
      const answer = schema.safeParse(output);
      if (answer.success) {
        return answer.data;
      }
      problem = z.prettifyError(answer.error);
    } catch (error) {
      if (!NoObjectGeneratedError.isInstance(error)) {
        throw error;
      }
      problem = error.message;
    }
  }
  throw new Error(`${model} gave no usable answer: ${problem}`);
};

/** The same items, each with a unit vector of its gist. */
export const embedGists = async <T extends { gist: string }>(
  items: T[]
): Promise<(T & { vector: number[] })[]> => {
  if (items.length === 0) {
    return [];
  }
  const { embeddings } = await embedMany({
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    model: respan().embedding(EMBEDDING_MODEL),
    values: items.map(({ gist }) => gist),
  });
  return items.map((item, index) => {
    const vector = embeddings[index];
    if (!vector) {
      throw new Error(`${EMBEDDING_MODEL} left out a vector`);
    }
    return { ...item, vector };
  });
};
