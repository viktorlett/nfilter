// Creates a fresh schema in the test database once per `vitest` run.
import { readFile } from "node:fs/promises";
import path from "node:path";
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
  const conn = await mysql.createConnection({ uri: url, multipleStatements: true });
  const tables = ["nf_action_messages", "nf_action_runs", "nf_views", "nf_records", "nf_columns", "nf_databases"];
  await conn.query(`SET FOREIGN_KEY_CHECKS = 0; ${tables.map((t) => `DROP TABLE IF EXISTS ${t};`).join(" ")} SET FOREIGN_KEY_CHECKS = 1;`);
  await conn.query(await readFile(path.resolve(__dirname, "../../db/schema.sql"), "utf8"));
  await conn.end();
}
