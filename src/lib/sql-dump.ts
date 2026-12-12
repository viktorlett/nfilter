// A plain-SQL backup of a MySQL database without mysqldump: for each table its CREATE TABLE and its rows as
// INSERTs, read in one consistent snapshot. Restore with `mysql <database> < backup.sql`.
// Used by scripts/backup.ts when mysqldump isn't installed.
import { escape, escapeId } from "mysql2";
import type { Connection, FieldPacket, TypeCastField } from "mysql2";
import type { Connection as PromiseConnection } from "mysql2/promise";

/** Rows per INSERT statement. */
const ROWS_PER_INSERT = 200;

/**
 * Read values the way they must be written back: JSON as its text (the driver would parse it into an object),
 * BINARY ids as Buffers (escaped as X'…'), dates, times and big numbers as the strings MySQL sent.
 */
export const dumpTypeCast = (field: TypeCastField, next: () => unknown) => (field.type === "JSON" ? field.string("utf8") : next());

/** A value as a SQL literal. */
export function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (Buffer.isBuffer(v)) return `X'${v.toString("hex")}'`;
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  return escape(String(v));
}

/** One multi-row INSERT for a table. */
export function insertStatement(table: string, columns: string[], rows: unknown[][]): string {
  const cols = columns.map((c) => escapeId(c)).join(", ");
  const values = rows.map((r) => `(${r.map(sqlLiteral).join(", ")})`).join(",\n  ");
  return `INSERT INTO ${escapeId(table)} (${cols}) VALUES\n  ${values};\n`;
}

/** Writes the whole database (structure and rows) as SQL. `conn` must have been opened with typeCast: dumpTypeCast. */
export async function dumpDatabase(conn: PromiseConnection, write: (chunk: string) => Promise<void> | void): Promise<{ tables: number; rows: number }> {
  const [[{ db }]] = (await conn.query("SELECT DATABASE() AS db")) as unknown as [[{ db: string }]];
  await conn.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await conn.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  let rows = 0;
  let tableCount = 0;
  try {
    const [tables] = (await conn.query(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY table_name",
    )) as unknown as [{ name: string }[]];
    await write(`-- nfilter backup of ${db}, ${new Date().toISOString()}\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;\nSET UNIQUE_CHECKS = 0;\n\n`);
    tableCount = tables.length;
    for (const { name } of tables) {
      const [[created]] = (await conn.query(`SHOW CREATE TABLE ${escapeId(name)}`)) as unknown as [[Record<string, string>]];
      await write(`DROP TABLE IF EXISTS ${escapeId(name)};\n${created["Create Table"]};\n\n`);
      rows += await dumpRows((conn as unknown as { connection: Connection }).connection, name, write);
      await write("\n");
    }
    await write("SET UNIQUE_CHECKS = 1;\nSET FOREIGN_KEY_CHECKS = 1;\n");
  } finally {
    await conn.query("COMMIT");
  }
  return { tables: tableCount, rows };
}

/** Streams a table's rows (no buffering of the whole table) and writes them in batches. */
function dumpRows(conn: Connection, table: string, write: (chunk: string) => Promise<void> | void): Promise<number> {
  return new Promise((resolve, reject) => {
    const query = conn.query({ sql: `SELECT * FROM ${escapeId(table)}`, rowsAsArray: true, typeCast: dumpTypeCast });
    let columns: string[] = [];
    let batch: unknown[][] = [];
    let total = 0;
    let pending: Promise<void> = Promise.resolve();
    const flush = () => {
      if (!batch.length) return;
      const stmt = insertStatement(table, columns, batch);
      batch = [];
      pending = pending.then(() => write(stmt));
    };
    query
      .on("fields", (fields: FieldPacket[]) => (columns = fields.map((f) => f.name)))
      .on("result", (row: unknown) => {
        batch.push(row as unknown[]);
        total++;
        if (batch.length >= ROWS_PER_INSERT) {
          conn.pause();
          flush();
          pending.then(() => conn.resume(), reject);
        }
      })
      .on("error", reject)
      .on("end", () => {
        flush();
        pending.then(() => resolve(total), reject);
      });
  });
}
