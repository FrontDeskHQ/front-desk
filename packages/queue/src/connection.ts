import Redis from "ioredis";
import { z } from "zod";

const QUEUE_COMMAND_TIMEOUT_MS = 15_000;

const optionalIntegerString = (minimum: number, maximum?: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(
      maximum === undefined
        ? z.number().int().min(minimum)
        : z.number().int().min(minimum).max(maximum)
    )
    .optional();

const redisEnvironmentSchema = z.object({
  NODE_ENV: z.string().optional(),
  REDIS_DB: optionalIntegerString(0),
  REDIS_HOST: z.string().min(1).optional(),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_PORT: optionalIntegerString(1, 65_535),
  REDIS_URL: z.string().min(1).optional(),
});

export const createQueueRedisConnection = (
  settings: { allowLocalhostFallback?: boolean } = {}
): Redis | null => {
  const environment = redisEnvironmentSchema.parse(process.env);
  const redisOptions = {
    commandTimeout: QUEUE_COMMAND_TIMEOUT_MS,
    maxRetriesPerRequest: null,
  } as const;
  if (environment.REDIS_URL) {
    return new Redis(environment.REDIS_URL, redisOptions);
  }
  const redisHost =
    environment.REDIS_HOST ??
    (settings.allowLocalhostFallback !== false &&
    environment.NODE_ENV !== "production"
      ? "localhost"
      : undefined);
  if (!redisHost) {
    return null;
  }
  const options: {
    db?: number;
    host: string;
    commandTimeout: number;
    maxRetriesPerRequest: null;
    password?: string;
    port?: number;
  } = {
    commandTimeout: QUEUE_COMMAND_TIMEOUT_MS,
    host: redisHost,
    maxRetriesPerRequest: null,
  };
  if (environment.REDIS_PORT !== undefined) {
    options.port = environment.REDIS_PORT;
  }
  if (environment.REDIS_PASSWORD) {
    options.password = environment.REDIS_PASSWORD;
  }
  if (environment.REDIS_DB !== undefined) {
    options.db = environment.REDIS_DB;
  }
  return new Redis(options);
};
