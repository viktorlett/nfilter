import { exec } from "@/lib/db";
import { createDatabase, insertRecords } from "@/lib/repo";
import type { ColumnInput } from "@/lib/schemas";
import type { RecordData } from "@/lib/types";

const TABLES = ["nf_action_messages", "nf_action_runs", "nf_views", "nf_records", "nf_columns", "nf_databases"];

/** Empties every table. Runs before each API test. */
export async function resetDb() {
  await exec("SET FOREIGN_KEY_CHECKS = 0");
  for (const t of TABLES) await exec(`TRUNCATE TABLE ${t}`);
  await exec("SET FOREIGN_KEY_CHECKS = 1");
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

/** Creates the "Customers" database with the five rows above. Returns its id. */
export async function seedCustomers(): Promise<number> {
  const id = await createDatabase({ name: "Customers", description: "test", columns: CUSTOMER_COLUMNS });
  await insertRecords(id, CUSTOMERS);
  return id;
}
