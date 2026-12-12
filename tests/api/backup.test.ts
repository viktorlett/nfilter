// scripts/backup.ts falls back to src/lib/sql-dump.ts when mysqldump isn't installed. The dump must restore to
// exactly the same tables and rows: binary ids, JSON, dates, decimals and text included.
import mysql from "mysql2/promise";
import { afterAll, describe, expect, it } from "vitest";
import * as views from "@/app/api/databases/[id]/views/route";
import * as viewColumns from "@/app/api/views/[viewId]/columns/route";
import * as cells from "@/app/api/views/[viewId]/cells/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import { insertRecords } from "@/lib/repo";
import { dumpDatabase, dumpTypeCast } from "@/lib/sql-dump";
import { buildAllIndexes, seedCustomers } from "../helpers/db";
import { and, call } from "../helpers/http";

const testUrl = new URL(process.env.DATABASE_URL!);
const testDb = decodeURIComponent(testUrl.pathname.slice(1));
const restoreDb = `${testDb.replace(/_test$/, "")}_backup_test`;
const restoreUrl = new URL(testUrl.href);
restoreUrl.pathname = `/${restoreDb}`;

afterAll(async () => {
  const c = await mysql.createConnection({ uri: testUrl.href });
  await c.query(`DROP DATABASE IF EXISTS \`${restoreDb}\``);
  await c.end();
});

async function checksums(uri: string): Promise<Record<string, string>> {
  const c = await mysql.createConnection({ uri });
  const [tables] = (await c.query(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' ORDER BY t",
  )) as unknown as [{ t: string }[]];
  const out: Record<string, string> = {};
  for (const { t } of tables) {
    const [[row]] = (await c.query(`CHECKSUM TABLE \`${t}\``)) as unknown as [[{ Checksum: number | string }]];
    out[t] = String(row.Checksum);
  }
  await c.end();
  return out;
}

describe("built-in SQL dump", () => {
  it("restores to the same tables and rows", async () => {
    const id = await seedCustomers();
    await insertRecords(id, [{ full_name: `O'Brien "quoted" \\ back\nslash ünïcode 😀`, plan: "Pro", lifetime_value: 12345.678 }]);
    await buildAllIndexes(id);
    const viewId = (await call(views.POST, { method: "POST", params: { id }, json: { name: "All", filter: and(), sorts: [], rowLimit: 3 } })).data.id;
    await call(viewColumns.POST, { method: "POST", params: { viewId }, json: { name: "Stage", type: "text" } });
    const rows = (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.records;
    await call(cells.PUT, { method: "PUT", params: { viewId }, json: { cells: [{ recordId: rows[0].id, columnKey: "stage", value: "Won" }] } });

    const conn = await mysql.createConnection({ uri: testUrl.href, dateStrings: true, supportBigNumbers: true, bigNumberStrings: true, typeCast: dumpTypeCast });
    let sql = "";
    const result = await dumpDatabase(conn, (chunk) => void (sql += chunk));
    await conn.end();
    expect(result.rows).toBeGreaterThan(rows.length);

    const admin = await mysql.createConnection({ uri: testUrl.href });
    await admin.query(`DROP DATABASE IF EXISTS \`${restoreDb}\``);
    await admin.query(`CREATE DATABASE \`${restoreDb}\``);
    await admin.end();
    const target = await mysql.createConnection({ uri: restoreUrl.href, multipleStatements: true });
    await target.query(sql);
    await target.end();

    const [before, after] = await Promise.all([checksums(testUrl.href), checksums(restoreUrl.href)]);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(after).toEqual(before);
  });
});
