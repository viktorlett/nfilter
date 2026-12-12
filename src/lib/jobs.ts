import "server-only";
import { and, asc, eq, lt, lte, sql } from "drizzle-orm";
import { jobs } from "@/db/schema";
import { db } from "./db";

export type Job = typeof jobs.$inferSelect;
/** Payloads are plain JSON; handlers validate what they read. */
export type JobHandler = (payload: Record<string, unknown>, job: Job) => Promise<void>;

const handlers = new Map<string, JobHandler>();
const STALE_AFTER_MINUTES = 10;

export function registerJob(type: string, handler: JobHandler) {
  handlers.set(type, handler);
}

export async function enqueue(type: string, payload: Record<string, unknown>, opts: { maxAttempts?: number } = {}) {
  const [{ id }] = await db()
    .insert(jobs)
    .values({ type, payload, maxAttempts: opts.maxAttempts ?? 3 })
    .$returningId();
  return id;
}

/** Atomically takes the oldest due job. Several workers can run at once; none takes the same job. */
export async function claimNext(): Promise<Job | null> {
  return db().transaction(async (tx) => {
    const [next] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.status, "queued"), lte(jobs.runAt, sql`CURRENT_TIMESTAMP`)))
      .orderBy(asc(jobs.id))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!next) return null;
    await tx
      .update(jobs)
      .set({ status: "running", attempts: next.attempts + 1, lockedAt: sql`CURRENT_TIMESTAMP` })
      .where(eq(jobs.id, next.id));
    return { ...next, status: "running" as const, attempts: next.attempts + 1 };
  });
}

/** Runs one claimed job. A failure is retried with backoff until maxAttempts, then marked failed. */
export async function runJob(job: Job) {
  const handler = handlers.get(job.type);
  try {
    if (!handler) throw new Error(`No handler registered for job type "${job.type}"`);
    await handler(job.payload, job);
    await db().update(jobs).set({ status: "completed", finishedAt: sql`CURRENT_TIMESTAMP`, error: null }).where(eq(jobs.id, job.id));
  } catch (e) {
    const message = (e as Error).message.slice(0, 1000);
    if (job.attempts < job.maxAttempts) {
      const delaySeconds = 5 * 2 ** job.attempts;
      await db()
        .update(jobs)
        .set({ status: "queued", error: message, lockedAt: null, runAt: sql`DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ${delaySeconds} SECOND)` })
        .where(eq(jobs.id, job.id));
    } else {
      await db().update(jobs).set({ status: "failed", error: message, finishedAt: sql`CURRENT_TIMESTAMP` }).where(eq(jobs.id, job.id));
    }
  }
}

/** Puts jobs whose worker died (running for too long) back in the queue. */
export async function requeueStale(): Promise<number> {
  const [res] = await db()
    .update(jobs)
    .set({ status: "queued", lockedAt: null })
    .where(and(eq(jobs.status, "running"), lt(jobs.lockedAt, sql`DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ${STALE_AFTER_MINUTES} MINUTE)`)));
  return res.affectedRows;
}

export async function getJob(id: string): Promise<Job | undefined> {
  const [row] = await db().select().from(jobs).where(eq(jobs.id, id));
  return row;
}
