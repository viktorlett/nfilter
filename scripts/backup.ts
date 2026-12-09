// Dumps the DATABASE_URL database to a .sql file with mysqldump, e.g. before a migration.
// Usage: npm run db:backup -- ../nfilter-db-backup.sql   (reads .env.local / .env)
// The password goes to mysqldump through MYSQL_PWD, so it never shows up in the process list.
import { loadEnvConfig } from "@next/env";
import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";

loadEnvConfig(process.cwd());

const MYSQLDUMP_CANDIDATES = [process.env.MYSQLDUMP, "/usr/local/mysql/bin/mysqldump", "/opt/homebrew/bin/mysqldump", "/usr/local/bin/mysqldump"];

function findMysqldump(): string {
  for (const c of MYSQLDUMP_CANDIDATES) if (c && existsSync(c)) return c;
  return "mysqldump"; // from PATH
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("Give the output file: npm run db:backup -- path/to/backup.sql");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local first.");
  const u = new URL(url);
  const args = [
    `--user=${decodeURIComponent(u.username)}`,
    `--host=${u.hostname}`,
    `--port=${u.port || "3306"}`,
    "--single-transaction",
    "--no-tablespaces",
    "--column-statistics=0",
    "--routines",
    u.pathname.slice(1),
  ];
  const file = createWriteStream(out);
  const child = spawn(findMysqldump(), args, { env: { ...process.env, MYSQL_PWD: decodeURIComponent(u.password) }, stdio: ["ignore", "pipe", "inherit"] });
  child.stdout.pipe(file);
  const code: number = await new Promise((resolve) => child.on("close", resolve));
  if (code !== 0) throw new Error(`mysqldump exited with ${code}`);
  console.log(`Backed up ${u.pathname.slice(1)} to ${out}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
