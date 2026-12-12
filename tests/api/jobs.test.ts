import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { jobs } from "@/db/schema";
import { db } from "@/lib/db";
import { claimNext, enqueue, getJob, registerJob, requeueStale, runJob } from "@/lib/jobs";
import { runPendingJobs, workerConcurrency } from "@/lib/worker";

describe("job queue", () => {
  it("runs queued jobs in order and marks them completed", async () => {
    const seen: number[] = [];
    registerJob("test.echo", async (p) => void seen.push(Number(p.n)));
    const a = await enqueue("test.echo", { n: 1 });
    const b = await enqueue("test.echo", { n: 2 });
    expect(await runPendingJobs()).toBe(2);
    expect(seen).toEqual([1, 2]);
    expect((await getJob(a))?.status).toBe("completed");
    expect((await getJob(b))?.attempts).toBe(1);
  });

  it("runs jobs several at a time, each once, up to the limit", async () => {
    let running = 0;
    let peak = 0;
    const seen: number[] = [];
    registerJob("test.slow", async (p) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 30));
      seen.push(Number(p.n));
      running--;
    });
    for (let n = 1; n <= 10; n++) await enqueue("test.slow", { n });
    expect(await runPendingJobs(6, 4)).toBe(6);
    expect(peak).toBe(4);
    expect(await runPendingJobs(100, 4)).toBe(4);
    expect(seen.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(await runPendingJobs(100, 4)).toBe(0);
  });

  it.each([
    [undefined, 1],
    ["", 1],
    ["4", 4],
    ["0", 1],
    ["-2", 1],
    ["2.5", 1],
    ["abc", 1],
    ["100", 32],
  ])("WORKER_CONCURRENCY=%j -> %i", (value, expected) => {
    expect(workerConcurrency(value)).toBe(expected);
  });

  it("never hands the same job to two workers", async () => {
    await enqueue("test.echo", { n: 1 });
    const claims = await Promise.all([claimNext(), claimNext(), claimNext()]);
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("retries a failing job with backoff, then marks it failed", async () => {
    const attempts = vi.fn(async () => {
      throw new Error("boom");
    });
    registerJob("test.fail", attempts);
    const id = await enqueue("test.fail", {}, { maxAttempts: 2 });

    await runPendingJobs();
    let job = await getJob(id);
    expect(job).toMatchObject({ status: "queued", attempts: 1, error: "boom" });
    expect(await runPendingJobs()).toBe(0); // not due yet: backoff

    await db().update(jobs).set({ runAt: sql`CURRENT_TIMESTAMP` }).where(eq(jobs.id, id));
    await runPendingJobs();
    job = await getJob(id);
    expect(job).toMatchObject({ status: "failed", attempts: 2, error: "boom" });
    expect(attempts).toHaveBeenCalledTimes(2);
  });

  it("fails jobs of an unknown type", async () => {
    const id = await enqueue("test.unknown", {}, { maxAttempts: 1 });
    await runPendingJobs();
    expect((await getJob(id))?.error).toMatch(/No handler/);
  });

  it("puts jobs of a dead worker back in the queue", async () => {
    const id = await enqueue("test.echo", { n: 1 });
    const job = await claimNext();
    expect(job?.id).toBe(id);
    expect(await requeueStale()).toBe(0); // just started
    await db().update(jobs).set({ lockedAt: sql`DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 11 MINUTE)` }).where(eq(jobs.id, id));
    expect(await requeueStale()).toBe(1);
    expect((await getJob(id))?.status).toBe("queued");
    expect(await runPendingJobs()).toBe(1);
  });

  it("runJob can be called directly for a claimed job", async () => {
    const id = await enqueue("test.echo", { n: 9 });
    const job = (await claimNext())!;
    await runJob(job);
    expect((await getJob(id))?.status).toBe("completed");
  });
});
