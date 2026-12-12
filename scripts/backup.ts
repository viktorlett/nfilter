// Backs up the DATABASE_URL database to a .sql file, e.g. before a migration.
// Usage: npm run db:backup -- ../nfilter-db-backup.sql   (reads .env.local / .env)
// Uses mysqldump when it is installed (MYSQLDUMP, the usual install paths, or PATH); otherwise writes the same kind
// of file itself (src/lib/sql-dump.ts). Restore either with: mysql -u <user> -p <database> < backup.sql
// The password goes to mysqldump through MYSQL_PWD, so it never shows up in the process list.
import { loadEnvConfig } from "@next/env";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, type WriteStream } from "node:fs";
import mysql from "mysql2/promise";
import { dumpDatabase, dumpTypeCast } from "../src/lib/sql-dump";

loadEnvConfig(process.cwd());

const MYSQLDUMP_CANDIDATES = [process.env.MYSQLDUMP, "/usr/local/mysql/bin/mysqldump", "/opt/homebrew/bin/mysqldump", "/usr/local/bin/mysqldump"];

function findMysqldump(): string | null {
  for (const c of MYSQLDUMP_CANDIDATES) if (c && existsSync(c)) return c;
  const onPath = spawnSync("mysqldump", ["--version"], { stdio: "ignore" });
  return onPath.error ? null : "mysqldump";
}

async function withMysqldump(bin: string, u: URL, out: string) {
  const args = [
    `--user=${decodeURIComponent(u.username)}`,
    `--host=${u.hostname}`,
    `--port=${u.port || "3306"}`,
    "--single-transaction",
    "--no-tablespaces",
    "--column-statistics=0",
    "--routines",
    decodeURIComponent(u.pathname.slice(1)),
  ];
  const file = createWriteStream(out);
  const child = spawn(bin, args, { env: { ...process.env, MYSQL_PWD: decodeURIComponent(u.password) }, stdio: ["ignore", "pipe", "inherit"] });
  child.stdout.pipe(file);
  const code: number = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (code !== 0) throw new Error(`mysqldump exited with ${code}`);
}

function writeTo(file: WriteStream) {
  return (chunk: string) => (file.write(chunk) ? undefined : new Promise<void>((r) => file.once("drain", () => r())));
}

async function withNode(url: string, out: string) {
  const conn = await mysql.createConnection({ uri: url, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, typeCast: dumpTypeCast });
  const file = createWriteStream(out);
  try {
    const { tables, rows } = await dumpDatabase(conn, writeTo(file));
    console.log(`mysqldump not found: wrote ${tables} tables and ${rows} rows with the built-in dump.`);
  } finally {
    await conn.end();
    await new Promise((r) => file.end(r));
  }
}

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("Give the output file: npm run db:backup -- path/to/backup.sql");
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local first.");
  const u = new URL(url);
  const bin = findMysqldump();
  if (bin) await withMysqldump(bin, u, out);
  else await withNode(url, out);
  console.log(`Backed up ${decodeURIComponent(u.pathname.slice(1))} to ${out}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
