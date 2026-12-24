import { log } from "@workspace/utils/logging";

const INTERVAL_MS = 10 * 60_000;

/** Queues what lost its job: now, then ten minutes after each sweep. */
export const startSweep = (sweep: () => Promise<void>): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    try {
      await sweep();
    } catch (error) {
      log.error({
        action: "loop_engine.sweep_failed",
        error: error instanceof Error ? error.message : String(error),
      });
    }
    if (!stopped) {
      timer = setTimeout(tick, INTERVAL_MS);
    }
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
