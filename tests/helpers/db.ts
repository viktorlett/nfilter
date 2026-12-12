import { getTableName, sql } from "drizzle-orm";
import { ALL_TABLES } from "@/db/schema";
import { db } from "@/lib/db";
import { enableIndex, isIndexable } from "@/lib/indexing";
import { createDatabase, getColumns, insertRecords } from "@/lib/repo";
import { testUser } from "./auth";
import { runPendingJobs } from "@/lib/worker";
import type { ColumnInput } from "@/lib/schemas";
import type { RecordData } from "@/lib/types";

/** Empties every table. Runs before each API test. */
export async function resetDb() {
  // One connection for all statements: FOREIGN_KEY_CHECKS is per session.
  await db().transaction(async (tx) => {
    await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
    for (const t of ALL_TABLES) await tx.execute(sql.raw(`TRUNCATE TABLE \`${getTableName(t)}\``));
    await tx.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
  });
}

export const CUSTOMER_COLUMNS: ColumnInput[] = [
  { name: "Full name", type: "text", required: true, options: [] },
  { name: "Email", type: "email", required: false, options: [] },
  { name: "Phone", type: "phone", required: false, options: [] },
  { name: "City", type: "select", required: false, options: ["Hanoi", "Da Nang", "Singapore"] },
  { name: "Plan", type: "select", required: true, options: ["Free", "Pro", "Enterprise"] },
  { name: "Lifetime value", type: "number", required: false, options: [] },
  { name: "Signed up", type: "date", required: false, options: [] },
  { name: "Subscribed", type: "boolean", required: false, options: [] },
];

export const CUSTOMERS: RecordData[] = [
  { full_name: "An Nguyen", email: "an@example.com", phone: "+84901111111", city: "Hanoi", plan: "Pro", lifetime_value: 1200, signed_up: "2025-01-10", subscribed: true },
  { full_name: "Binh Tran", email: "binh@example.com", phone: null, city: "Da Nang", plan: "Free", lifetime_value: 0, signed_up: "2024-06-01", subscribed: false },
  { full_name: "Chi Le", email: null, phone: "+6581234567", city: "Singapore", plan: "Enterprise", lifetime_value: 9800.5, signed_up: "2025-07-20", subscribed: true },
  { full_name: "Dung Pham", email: "dung@example.com", phone: "+84902222222", city: null, plan: "Pro", lifetime_value: null, signed_up: null, subscribed: false },
  { full_name: "Giang 100%_off", email: "an@example.com", phone: "+84903333333", city: "Hanoi", plan: "Enterprise", lifetime_value: 450, signed_up: "2026-02-28", subscribed: true },
];

/**
 * Creates the "Customers" database with the five rows above. Returns its id.
 * By default no column is indexed, as in the app (queries read the JSON). `indexed: true` indexes every
 * indexable column after the rows are in and waits for the build (a backfill); `"before-rows"` turns the
 * indexes on while the database is empty, so the rows are indexed as they are written.
 */
export async function seedCustomers(opts: { indexed?: boolean | "before-rows"; workspaceId?: string } = {}): Promise<string> {
  const id = await createDatabase(opts.workspaceId ?? testUser().workspaceId, {
    name: "Customers",
    description: "test",
    columns: CUSTOMER_COLUMNS,
  });
  if (opts.indexed === "before-rows") await setAllIndexes(id, true);
  await insertRecords(id, CUSTOMERS);
  if (opts.indexed === true) await buildAllIndexes(id);
  return id;
}

/** Turns every index off, for tests of the plain JSON query path. */
export async function setAllIndexes(databaseId: string, on: boolean) {
  const { disableIndex } = await import("@/lib/indexing");
  for (const c of await getColumns(databaseId)) {
    if (on) await enableIndex(c.id).catch(() => {});
    else await disableIndex(c.id);
  }
}

/** Makes sure every indexable column of the database is indexed and the background build has finished. */
export async function buildAllIndexes(databaseId: string) {
  for (const c of await getColumns(databaseId)) if (isIndexable(c.type)) await enableIndex(c.id);
  await runPendingJobs();
  const cols = await getColumns(databaseId);
  for (const c of cols) if (isIndexable(c.type)) expectReady(c.indexStatus, c.key);
}

function expectReady(status: string, key: string) {
  if (status !== "ready") throw new Error(`Index for ${key} is ${status}, expected ready`);
}
