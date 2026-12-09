import "server-only";
import "./job-handlers";
import { purgeExpiredSessions } from "./auth";
import { claimNext, requeueStale, runJob } from "./jobs";

/** Runs queued jobs until none are due. Returns how many ran. Used by the worker loop and by tests. */
export async function runPendingJobs(limit = 1000): Promise<number> {
  let ran = 0;
  while (ran < limit) {
    const job = await claimNext();
    if (!job) break;
    await runJob(job);
    ran++;
  }
  return ran;
}

let lastSessionPurge = 0;

declare global {
  var __nfilterWorker: NodeJS.Timeout | undefined;
}

/** Polls for jobs in this process. Started from instrumentation.ts; set NFILTER_WORKER=off to disable. */
export function startWorker(intervalMs = 2000) {
  if (globalThis.__nfilterWorker) return;
  let busy = false;
  globalThis.__nfilterWorker = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await requeueStale();
      await runPendingJobs(50);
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
