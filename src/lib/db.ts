import "server-only";
import mysql from "mysql2/promise";

declare global {
  var __nfilterPool: mysql.Pool | undefined;
}

function createPool(): mysql.Pool {
  const uri = process.env.DATABASE_URL;
  if (!uri) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  return mysql.createPool({
    uri,
    connectionLimit: 10,
    // Return JSON columns parsed, dates as strings so they serialize cleanly.
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
  });
}

/** One pool per process (kept across hot reloads in development). */
export function pool(): mysql.Pool {
  if (!globalThis.__nfilterPool) globalThis.__nfilterPool = createPool();
  return globalThis.__nfilterPool;
}

export async function query<T = mysql.RowDataPacket>(sql: string, params: unknown[] = []): Promise<T[]> {
  const [rows] = await pool().query(sql, params);
  return rows as T[];
}

export async function exec(sql: string, params: unknown[] = []): Promise<mysql.ResultSetHeader> {
  const [result] = await pool().query(sql, params);
  return result as mysql.ResultSetHeader;
}

export async function transaction<T>(fn: (conn: mysql.PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
