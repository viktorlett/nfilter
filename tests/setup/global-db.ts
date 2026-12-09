// Rebuilds the test database from the Drizzle migrations once per `vitest` run.
import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";
import { loadEnv } from "vite";

export default async function setup() {
  const env = loadEnv("test", process.cwd(), "");
  const url =
    env.TEST_DATABASE_URL ?? "mysql://nfilter:nfilter@localhost:3306/nfilter_test?allowPublicKeyRetrieval=true";
  const dbName = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!dbName.endsWith("_test")) {
    throw new Error(`Refusing to run API tests against "${dbName}": the test database name must end in _test.`);
  }
  const conn = await mysql.createConnection({ uri: url });
  const db = drizzle(conn);
  // Drop everything (including Drizzle's migration journal) so every run starts from migration 0000.
  const [tables] = (await db.execute(
    sql`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()`,
  )) as unknown as [{ name: string }[]];
  await db.execute(sql`SET FOREIGN_KEY_CHECKS = 0`);
  for (const t of tables) await db.execute(sql.raw(`DROP TABLE \`${t.name}\``));
  await db.execute(sql`SET FOREIGN_KEY_CHECKS = 1`);
  await migrate(db, { migrationsFolder: path.resolve(__dirname, "../../drizzle") });
  await conn.end();
}
