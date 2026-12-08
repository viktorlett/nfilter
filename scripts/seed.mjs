// Creates a sample "Customers" database with 200 rows and two saved views.
// Usage: npm run db:seed
import mysql from "mysql2/promise";
import { loadEnv } from "./env.mjs";

loadEnv();
const conn = await mysql.createConnection({ uri: process.env.DATABASE_URL });

const [res] = await conn.query("INSERT INTO nf_databases (name, description) VALUES (?, ?)", [
  "Customers (sample)",
  "Sample data created by npm run db:seed",
]);
const dbId = res.insertId;
const columns = [
  ["Full name", "full_name", "text", 1, []],
  ["Email", "email", "email", 0, []],
  ["Phone", "phone", "phone", 0, []],
  ["City", "city", "select", 0, ["Hanoi", "Ho Chi Minh City", "Da Nang", "Singapore", "Bangkok"]],
  ["Plan", "plan", "select", 1, ["Free", "Pro", "Enterprise"]],
  ["Lifetime value", "lifetime_value", "number", 0, []],
  ["Signed up", "signed_up", "date", 0, []],
  ["Subscribed", "subscribed", "boolean", 0, []],
];
for (const [i, [name, key, type, required, options]] of columns.entries()) {
  await conn.query(
    "INSERT INTO nf_columns (database_id, name, `key`, type, required, options, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [dbId, name, key, type, required, JSON.stringify(options), i],
  );
}

const first = ["An", "Binh", "Chi", "Dung", "Giang", "Hoa", "Khanh", "Linh", "Minh", "Nam", "Phuong", "Quang", "Thao", "Trang", "Tuan", "Vy"];
const last = ["Nguyen", "Tran", "Le", "Pham", "Hoang", "Vu", "Dang", "Bui"];
const cities = columns[3][4];
const plans = ["Free", "Free", "Free", "Pro", "Pro", "Enterprise"];
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];

const rows = [];
for (let i = 0; i < 200; i++) {
  const f = pick(first);
  const l = pick(last);
  const d = new Date(Date.UTC(2024, 0, 1) + Math.floor(rand() * 900) * 86400000).toISOString().slice(0, 10);
  rows.push([
    dbId,
    JSON.stringify({
      full_name: `${f} ${l}`,
      email: rand() < 0.9 ? `${f}.${l}${i}@example.com`.toLowerCase() : null,
      phone: rand() < 0.8 ? `+849${String(10000000 + Math.floor(rand() * 89999999))}` : null,
      city: pick(cities),
      plan: pick(plans),
      lifetime_value: Math.round(rand() * 500000) / 100,
      signed_up: d,
      subscribed: rand() < 0.7,
    }),
  ]);
}
await conn.query("INSERT INTO nf_records (database_id, data) VALUES ?", [rows]);

const views = [
  [
    "Paying customers in Vietnam",
    {
      type: "group",
      conjunction: "and",
      children: [
        { type: "condition", columnKey: "plan", operator: "is_any_of", value: ["Pro", "Enterprise"] },
        { type: "condition", columnKey: "city", operator: "is_any_of", value: ["Hanoi", "Ho Chi Minh City", "Da Nang"] },
      ],
    },
    [{ columnKey: "lifetime_value", direction: "desc" }],
  ],
  [
    "Subscribed, high value",
    {
      type: "group",
      conjunction: "and",
      children: [
        { type: "condition", columnKey: "subscribed", operator: "is_true" },
        { type: "condition", columnKey: "lifetime_value", operator: "gte", value: "2500" },
        { type: "condition", columnKey: "email", operator: "is_not_empty" },
      ],
    },
    [],
  ],
];
for (const [name, filter, sorts] of views) {
  await conn.query("INSERT INTO nf_views (database_id, name, filter, sorts) VALUES (?, ?, ?, ?)", [
    dbId,
    name,
    JSON.stringify(filter),
    JSON.stringify(sorts),
  ]);
}
await conn.end();
console.log(`Created sample database #${dbId} with ${rows.length} rows and ${views.length} views.`);
