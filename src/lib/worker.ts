import "server-only";
import "./job-handlers";
import { purgeExpiredSessions } from "./auth";
import { claimNext, requeueStale, runJob } from "./jobs";

/**
 * Runs queued jobs until none are due, `concurrency` at a time (each lane claims its own job; claimNext never
 * hands one job to two lanes). Returns how many ran. Used by the worker loop and by tests.
 */
export async function runPendingJobs(limit = 1000, concurrency = 1): Promise<number> {
  let ran = 0;
  const lane = async () => {
    while (ran < limit) {
      ran++; // reserve a slot before claiming, so lanes together never run more than `limit`
      const job = await claimNext();
      if (!job) {
        ran--;
        return;
      }
      await runJob(job);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(concurrency)) }, lane));
  return ran;
}

/** WORKER_CONCURRENCY: how many jobs one worker process runs at once (1 to 32, default 1). */
export function workerConcurrency(value = process.env.WORKER_CONCURRENCY): number {
  const n = Number(value?.trim() || 1);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 32) : 1;
}

let lastSessionPurge = 0;

declare global {
  var __nfilterWorker: NodeJS.Timeout | undefined;
}

/**
 * Polls for jobs in this process, WORKER_CONCURRENCY at a time. Started from instrumentation.ts (set
 * NFILTER_WORKER=off to disable) or on its own with `npm run worker` (scripts/worker.ts).
 */
export function startWorker(intervalMs = 2000, concurrency = workerConcurrency()) {
  if (globalThis.__nfilterWorker) return;
  let busy = false;
  globalThis.__nfilterWorker = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await requeueStale();
      await runPendingJobs(50 * concurrency, concurrency);
      if (Date.now() - lastSessionPurge > 60 * 60 * 1000) {
        lastSessionPurge = Date.now();
        await purgeExpiredSessions();
      }
    } catch (e) {
      console.error("[worker]", e);
    } finally {
      busy = false;
    }
  }, intervalMs);
  globalThis.__nfilterWorker.unref?.();
}

/** Stops the polling loop; a job that is running finishes first only if the caller waits for it. */
export function stopWorker() {
  if (globalThis.__nfilterWorker) clearInterval(globalThis.__nfilterWorker);
  globalThis.__nfilterWorker = undefined;
}
