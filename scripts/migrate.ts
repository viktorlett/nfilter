// Applies pending Drizzle migrations from drizzle/ to DATABASE_URL.
// Usage: npm run db:migrate   (reads .env.local / .env)
import { loadEnvConfig } from "@next/env";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";

loadEnvConfig(process.cwd());

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local first.");
  const conn = await mysql.createConnection({ uri: url });
  await migrate(drizzle(conn), { migrationsFolder: "drizzle" });
  await conn.end();
  console.log("Migrations applied.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
