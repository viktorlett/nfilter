// Creates a sample "Customers" database with 200 rows and two saved views.
// Usage: npm run db:seed
import { loadEnvConfig } from "@next/env";
import { asc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "../src/db/schema";
import type { FilterGroup, RecordData, SortRule } from "../src/lib/types";
import { normalizeUuid } from "../src/lib/uuid";

loadEnvConfig(process.cwd());

const CITIES = ["Hanoi", "Ho Chi Minh City", "Da Nang", "Singapore", "Bangkok"];
const COLUMNS = [
  { name: "Full name", key: "full_name", type: "text", required: true },
  { name: "Email", key: "email", type: "email" },
  { name: "Phone", key: "phone", type: "phone" },
  { name: "City", key: "city", type: "select", options: CITIES },
  { name: "Plan", key: "plan", type: "select", required: true, options: ["Free", "Pro", "Enterprise"] },
  { name: "Lifetime value", key: "lifetime_value", type: "number" },
  { name: "Signed up", key: "signed_up", type: "date" },
  { name: "Subscribed", key: "subscribed", type: "boolean" },
] as const;

const VIEWS: { name: string; filter: FilterGroup; sorts: SortRule[] }[] = [
  {
    name: "Paying customers in Vietnam",
    filter: {
      type: "group",
      conjunction: "and",
      children: [
        { type: "condition", columnKey: "plan", operator: "is_any_of", value: ["Pro", "Enterprise"] },
        { type: "condition", columnKey: "city", operator: "is_any_of", value: ["Hanoi", "Ho Chi Minh City", "Da Nang"] },
      ],
    },
    sorts: [{ columnKey: "lifetime_value", direction: "desc" }],
  },
  {
    name: "Subscribed, high value",
    filter: {
      type: "group",
      conjunction: "and",
      children: [
        { type: "condition", columnKey: "subscribed", operator: "is_true" },
        { type: "condition", columnKey: "lifetime_value", operator: "gte", value: "2500" },
        { type: "condition", columnKey: "email", operator: "is_not_empty" },
      ],
    },
    sorts: [],
  },
];

function sampleRows(n: number): RecordData[] {
  const first = ["An", "Binh", "Chi", "Dung", "Giang", "Hoa", "Khanh", "Linh", "Minh", "Nam", "Phuong", "Quang", "Thao", "Trang", "Tuan", "Vy"];
  const last = ["Nguyen", "Tran", "Le", "Pham", "Hoang", "Vu", "Dang", "Bui"];
  const plans = ["Free", "Free", "Free", "Pro", "Pro", "Enterprise"];
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  return Array.from({ length: n }, (_, i) => {
    const f = pick(first);
    const l = pick(last);
    return {
      full_name: `${f} ${l}`,
      email: rand() < 0.9 ? `${f}.${l}${i}@example.com`.toLowerCase() : null,
      phone: rand() < 0.8 ? `+849${String(10000000 + Math.floor(rand() * 89999999))}` : null,
      city: pick(CITIES),
      plan: pick(plans),
      lifetime_value: Math.round(rand() * 500000) / 100,
      signed_up: new Date(Date.UTC(2024, 0, 1) + Math.floor(rand() * 900) * 86400000).toISOString().slice(0, 10),
      subscribed: rand() < 0.7,
    };
  });
}

type SeedTx = Parameters<Parameters<ReturnType<typeof drizzle<typeof schema>>["transaction"]>[0]>[0];

/**
 * The workspace to put the sample in: SEED_WORKSPACE_ID, else the oldest workspace. With none, creates
 * "My workspace"; the first account to sign up takes it over, or the oldest account owns it if one exists.
 */
async function seedWorkspace(tx: SeedTx): Promise<string> {
  if (process.env.SEED_WORKSPACE_ID) {
    const id = normalizeUuid(process.env.SEED_WORKSPACE_ID);
    if (!id) throw new Error("SEED_WORKSPACE_ID must be a workspace id (a UUID)");
    return id;
  }
  const [first] = await tx.select({ id: schema.workspaces.id }).from(schema.workspaces).orderBy(asc(schema.workspaces.id)).limit(1);
  if (first) return first.id;
  const [{ id }] = await tx.insert(schema.workspaces).values({ name: "My workspace" }).$returningId();
  const [user] = await tx.select({ id: schema.users.id }).from(schema.users).orderBy(asc(schema.users.id)).limit(1);
  if (user) await tx.insert(schema.workspaceMembers).values({ workspaceId: id, userId: user.id, role: "owner" });
  return id;
}

async function main() {
  const conn = await mysql.createConnection({ uri: process.env.DATABASE_URL! });
  const db = drizzle(conn, { schema, mode: "default" });
  const rows = sampleRows(200);
  const id = await db.transaction(async (tx) => {
    const workspaceId = await seedWorkspace(tx);
    const [{ id }] = await tx
      .insert(schema.databases)
      .values({ workspaceId, name: "Customers (sample)", description: "Sample data created by npm run db:seed" })
      .$returningId();
    await tx.insert(schema.columns).values(
      COLUMNS.map((c, position) => ({
        databaseId: id,
        name: c.name,
        key: c.key,
        type: c.type,
        required: "required" in c ? c.required : false,
        options: "options" in c ? [...c.options] : [],
        position,
      })),
    );
    await tx.insert(schema.records).values(rows.map((data) => ({ databaseId: id, data })));
    await tx.insert(schema.views).values(VIEWS.map((v) => ({ databaseId: id, ...v })));
    return id;
  });
  await conn.end();
  console.log(`Created sample database ${id} with ${rows.length} rows and ${VIEWS.length} views.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
