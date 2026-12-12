// Runs background jobs (large or queued email/SMS/WhatsApp sends) in their own process.
// Usage: npm run worker    (reads .env.local / .env; WORKER_CONCURRENCY=4 runs 4 jobs at once)
// Run as many of these as you like, on one machine or several: a job is only ever claimed by one worker.
// When this runs, set NFILTER_WORKER=off for the web app so sends don't also run inside it (optional).
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  const { startWorker, stopWorker, workerConcurrency } = await import("@/lib/worker");
  const { closeDb } = await import("@/lib/db");
  const concurrency = workerConcurrency();
  const interval = Number(process.env.WORKER_POLL_MS) || 2000;
  startWorker(interval, concurrency);
  // The loop's timer is unref'd for the web app; keep this process alive.
  const keepAlive = setInterval(() => {}, 1 << 30);
  console.log(`[worker] running ${concurrency} job(s) at a time, polling every ${interval} ms`);

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal}: stopping`);
    stopWorker();
    clearInterval(keepAlive);
    // A job that was running is put back in the queue after 10 minutes and resumes without resending.
    await closeDb().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
