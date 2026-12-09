import "server-only";
import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "@/db/schema";

export type Db = MySql2Database<typeof schema>;
/** A transaction handle from `db().transaction(...)`; it has the same query API as Db. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

declare global {
  var __nfilterPool: mysql.Pool | undefined;
  var __nfilterDb: Db | undefined;
}

function createPool(): mysql.Pool {
  const uri = process.env.DATABASE_URL;
  if (!uri) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  return mysql.createPool({ uri, connectionLimit: 10, dateStrings: true, supportBigNumbers: true, bigNumberStrings: false });
}

/** One Drizzle client (and mysql2 pool) per process, kept across hot reloads in development. */
export function db(): Db {
  if (!globalThis.__nfilterDb) {
    globalThis.__nfilterPool ??= createPool();
    globalThis.__nfilterDb = drizzle(globalThis.__nfilterPool, { schema, mode: "default" });
  }
  return globalThis.__nfilterDb;
}

export async function closeDb() {
  await globalThis.__nfilterPool?.end();
  globalThis.__nfilterPool = undefined;
  globalThis.__nfilterDb = undefined;
}
