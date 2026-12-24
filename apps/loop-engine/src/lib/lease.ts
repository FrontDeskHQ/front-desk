import { randomUUID } from "node:crypto";

import type Redis from "ioredis";

const TTL_MS = 30_000;

const RELEASE_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0`;

const RENEW_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
end
return 0`;

export type LeaseResult<T> = { held: false } | { held: true; value: T };

/**
 * Runs `operation` while holding `key` across every process, or returns
 * `held: false` straight away when someone else has it. The lease renews itself
 * and expires on its own if this process dies.
 */
export const withLease = async <T>(
  redis: Redis,
  key: string,
  operation: () => Promise<T>
): Promise<LeaseResult<T>> => {
  const token = randomUUID();
  if (!(await redis.set(key, token, "PX", TTL_MS, "NX"))) {
    return { held: false };
  }

  const renewal = setInterval(() => {
    // A missed renewal is retried on the next tick, well before the TTL.
    redis.eval(RENEW_SCRIPT, 1, key, token, TTL_MS).catch(() => {});
  }, TTL_MS / 3);

  try {
    return { held: true, value: await operation() };
  } finally {
    clearInterval(renewal);
    // If this fails the TTL frees the key.
    await redis.eval(RELEASE_SCRIPT, 1, key, token).catch(() => {});
  }
};
