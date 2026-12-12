import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { uuidSql } from "@/lib/uuid-sql";
import { MISSING_ID } from "../helpers/ids";
import * as columns from "@/app/api/databases/[id]/columns/route";
import * as columnIndex from "@/app/api/databases/[id]/columns/[columnId]/index/route";
import * as column from "@/app/api/databases/[id]/columns/[columnId]/route";
import * as database from "@/app/api/databases/[id]/route";
import * as records from "@/app/api/databases/[id]/records/route";
import * as record from "@/app/api/databases/[id]/records/[recordId]/route";
import * as bulkDelete from "@/app/api/databases/[id]/records/delete/route";
import * as importRoute from "@/app/api/databases/[id]/import/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as databases from "@/app/api/databases/route";
import { columns as columnsT } from "@/db/schema";
import { db } from "@/lib/db";
import { MAX_INDEXED_PER_DATABASE } from "@/lib/indexing";
import { runPendingJobs } from "@/lib/worker";
import { and, call, cond, csvForm } from "../helpers/http";
import { buildAllIndexes, seedCustomers, setAllIndexes } from "../helpers/db";

const getColumns = async (id: string) => (await call(database.GET, { params: { id } })).data.columns;
const col = async (id: string, key: string) => (await getColumns(id)).find((c: { key: string }) => c.key === key);

/** Index rows as the database holds them: [record, column key, num, str, trunc], sorted. */
async function indexRows(databaseId: string) {
  const [rows] = (await db().execute(sql`
    SELECT BIN_TO_UUID(r.id) AS record_id, c.\`key\` AS col, ri.num, ri.str, ri.trunc
    FROM record_index ri
    JOIN records r ON r.id = ri.record_id
    JOIN nf_columns c ON c.id = ri.column_id
    WHERE r.database_id = ${uuidSql(databaseId)}
    ORDER BY r.id, c.\`key\``)) as unknown as [Record<string, unknown>[]];
  return rows.map((r) => [r.record_id, r.col, r.num === null ? null : Number(r.num), r.str, Number(r.trunc)]);
}

describe("no automatic indexing", () => {
  it("creates databases and columns without an index", async () => {
    const id = await seedCustomers();
    for (const c of await getColumns(id)) expect(c.indexStatus).toBe("none");
    const created = await call(columns.POST, { method: "POST", params: { id }, json: { name: "Notes", type: "text" } });
    expect(created.data.indexStatus).toBe("none");
    expect(await runPendingJobs()).toBe(0);
    expect(Number(((await db().execute(sql`SELECT COUNT(*) AS n FROM record_index`)) as unknown as [[{ n: number }]])[0][0].n)).toBe(0);
  });

  it("makes header columns from a first import without an index", async () => {
    const empty = await call(databases.POST, { method: "POST", json: { name: "E" } });
    await call(importRoute.POST, { method: "POST", params: { id: empty.data.id }, body: csvForm("Name,Age\nAn,4\n") });
    expect((await getColumns(empty.data.id)).map((c: { indexStatus: string }) => c.indexStatus)).toEqual(["none", "none"]);
  });

  it("indexes a column of an empty database at once when turned on", async () => {
    const empty = await call(databases.POST, { method: "POST", json: { name: "E", columns: [{ name: "A", type: "number" }] } });
    const a = (await getColumns(empty.data.id))[0];
    const on = await call(columnIndex.PUT, { method: "PUT", params: { id: empty.data.id, columnId: a.id } });
    expect(on.data.indexStatus).toBe("ready");
  });

  it("refuses to index past the per-database limit", async () => {
    const many = Array.from({ length: MAX_INDEXED_PER_DATABASE + 1 }, (_, i) => ({ name: `C${i}`, type: "text" }));
    const res = await call(databases.POST, { method: "POST", json: { name: "Wide", columns: many } });
    const cols = await getColumns(res.data.id);
    for (const c of cols.slice(0, MAX_INDEXED_PER_DATABASE)) {
      expect((await call(columnIndex.PUT, { method: "PUT", params: { id: res.data.id, columnId: c.id } })).status).toBe(200);
    }
    const enable = await call(columnIndex.PUT, { method: "PUT", params: { id: res.data.id, columnId: cols.at(-1).id } });
    expect(enable.status).toBe(400);
    expect(enable.data.error).toMatch(/at most 20/);
  });
});

describe("index endpoints", () => {
  it("turns an index off and on again, backfilling existing rows", async () => {
    const id = await seedCustomers({ indexed: "before-rows" });
    const plan = await col(id, "plan");
    const before = await indexRows(id);

    const off = await call(columnIndex.DELETE, { method: "DELETE", params: { id, columnId: plan.id } });
    expect(off.data.indexStatus).toBe("none");
    expect((await indexRows(id)).filter((r) => r[1] === "plan")).toEqual([]);

    const on = await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: plan.id } });
    expect(on.data.indexStatus).toBe("building");
    await runPendingJobs();
    expect((await col(id, "plan")).indexStatus).toBe("ready");
    expect(await indexRows(id)).toEqual(before); // identical to what write-time maintenance produced
  });

  it("refuses to index checkbox columns and unknown columns", async () => {
    const id = await seedCustomers();
    const subscribed = await col(id, "subscribed");
    expect((await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: subscribed.id } })).status).toBe(400);
    expect((await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: MISSING_ID } })).status).toBe(404);
  });

  it("records a failed build and lets it be retried", async () => {
    const id = await seedCustomers({ indexed: false });
    const plan = await col(id, "plan");
    await db().update(columnsT).set({ indexStatus: "building" }).where(eq(columnsT.id, plan.id));
    await db().execute(sql`RENAME TABLE record_index TO nf_record_index_gone`);
    try {
      await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: plan.id } }); // already building: no-op
      const { enqueue } = await import("@/lib/jobs");
      await enqueue("index.build", { columnId: plan.id }, { maxAttempts: 1 });
      await runPendingJobs();
    } finally {
      await db().execute(sql`RENAME TABLE nf_record_index_gone TO record_index`);
    }
    const failed = await col(id, "plan");
    expect(failed.indexStatus).toBe("failed");
    expect(failed.indexError).toBeTruthy();

    const retry = await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: plan.id } });
    expect(retry.data.indexStatus).toBe("building");
    await runPendingJobs();
    expect((await col(id, "plan")).indexStatus).toBe("ready");
  });
});

describe("index maintenance", () => {
  it("indexes exactly the rows a partial import (skipInvalid) inserted", async () => {
    const id = await seedCustomers({ indexed: "before-rows" });
    const before = new Set((await indexRows(id)).map((r) => r[0]));
    const res = await call(importRoute.POST, {
      method: "POST",
      url: "/?skipInvalid=1",
      params: { id },
      body: csvForm("Full name,Plan,Lifetime value\nPia Part,Pro,12\nBad Part,Gold,1\nQuy Part,Free,abc\nRan Part,Free,3\n"),
    });
    expect(res.data).toMatchObject({ inserted: 2, skippedCount: 2 });
    const rows = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("full_name", "contains", "Part")) } });
    const ids = rows.data.records.map((r: { id: string }) => r.id).sort();
    expect(rows.data.records.map((r: { data: { full_name: string } }) => r.data.full_name).sort()).toEqual(["Pia Part", "Ran Part"]);
    const indexed = (await indexRows(id)).filter((r) => !before.has(r[0]));
    expect([...new Set(indexed.map((r) => r[0]))].sort()).toEqual(ids);
    expect(indexed).toEqual(expect.arrayContaining([[ids[0], "lifetime_value", 12, null, 0], [ids[1], "lifetime_value", 3, null, 0]]));
  });

  it("keeps index rows in step with created, edited, imported and deleted rows", async () => {
    const id = await seedCustomers({ indexed: "before-rows" });
    const created = await call(records.POST, {
      method: "POST",
      params: { id },
      json: { data: { full_name: "Zed Zoe", email: "Zed@X.io", plan: "pro", lifetime_value: "7.5", signed_up: "2026-03-01" } },
    });
    const recordId = created.data.id;
    const rowsOf = async (rid: number) => (await indexRows(id)).filter((r) => r[0] === rid);
    expect(await rowsOf(recordId)).toEqual(
      expect.arrayContaining([
        [recordId, "full_name", null, "zed zoe", 0],
        [recordId, "email", null, "zed@x.io", 0],
        [recordId, "plan", null, "pro", 0],
        [recordId, "lifetime_value", 7.5, null, 0],
        [recordId, "signed_up", null, "2026-03-01", 0],
        [recordId, "city", null, null, 0],
      ]),
    );

    await call(record.PATCH, { method: "PATCH", params: { id, recordId }, json: { data: { lifetime_value: "99", city: "Hanoi", email: null } } });
    const after = await rowsOf(recordId);
    expect(after).toEqual(expect.arrayContaining([[recordId, "lifetime_value", 99, null, 0], [recordId, "city", null, "hanoi", 0], [recordId, "email", null, null, 0]]));
    expect(after.find((r) => r[1] === "full_name")).toEqual([recordId, "full_name", null, "zed zoe", 0]);

    const imported = await call(importRoute.POST, {
      method: "POST",
      params: { id },
      body: csvForm("Full name,Plan,Lifetime value\nImp One,Free,1\nImp Two,Pro,2\n"),
    });
    expect(imported.data.inserted).toBe(2);
    const found = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("lifetime_value", "lte", "2"), cond("full_name", "starts_with", "imp")), sorts: [{ columnKey: "lifetime_value", direction: "desc" }] } });
    expect(found.data.records.map((r: { data: { full_name: string } }) => r.data.full_name)).toEqual(["Imp Two", "Imp One"]);

    await call(record.DELETE, { method: "DELETE", params: { id, recordId } });
    await call(bulkDelete.POST, { method: "POST", params: { id }, json: { ids: found.data.records.map((r: { id: string }) => r.id) } });
    expect((await indexRows(id)).filter((r) => r[0] === recordId)).toEqual([]);
    expect(await indexRows(id)).toHaveLength(5 * 7); // the five seeded rows x seven indexed columns
  });

  it("a backfill and write-time maintenance produce identical index rows", async () => {
    const live = await seedCustomers({ indexed: "before-rows" }); // maintained on insert
    const backfilled = await seedCustomers({ indexed: false });
    await buildAllIndexes(backfilled); // built by the job
    const strip = (rows: unknown[][]) => rows.map(([, ...rest]) => rest);
    expect(strip(await indexRows(backfilled))).toEqual(strip(await indexRows(live)));
  });

  it("removes index rows when a column or database is deleted", async () => {
    const id = await seedCustomers({ indexed: "before-rows" });
    const plan = await col(id, "plan");
    await call(column.DELETE, { method: "DELETE", params: { id, columnId: plan.id } });
    expect((await indexRows(id)).filter((r) => r[1] === "plan")).toEqual([]);
    await call(database.DELETE, { method: "DELETE", params: { id } });
    const [rows] = (await db().execute(sql`SELECT COUNT(*) AS n FROM record_index`)) as unknown as [{ n: number }[]];
    expect(Number(rows[0].n)).toBe(0);
  });
});

describe("values that don't fit the index key", () => {
  const LONG = `${"a".repeat(260)} needle ${"b".repeat(10)}`;
  const OTHER_LONG = `${"a".repeat(260)} other`;

  it.each([false, true])("text longer than 255 characters filters correctly (indexed: %s)", async (indexed) => {
    const id = await seedCustomers({ indexed });
    await call(records.POST, { method: "POST", params: { id }, json: { data: { full_name: LONG, plan: "Free" } } });
    await call(records.POST, { method: "POST", params: { id }, json: { data: { full_name: OTHER_LONG, plan: "Free" } } });
    const count = async (filter: object) => (await call(query.POST, { method: "POST", params: { id }, json: { filter: and(filter) } })).data.total;

    expect(await count(cond("full_name", "contains", "needle"))).toBe(1); // only visible beyond character 255
    expect(await count(cond("full_name", "contains", "other"))).toBe(1);
    expect(await count(cond("full_name", "not_contains", "needle"))).toBe(6);
    expect(await count(cond("full_name", "ends_with", "bbbbbbbbbb"))).toBe(1);
    expect(await count(cond("full_name", "starts_with", "aaaa"))).toBe(2);
    expect(await count(cond("full_name", "equals", LONG))).toBe(1);
    expect(await count(cond("full_name", "equals", "a".repeat(254)))).toBe(0);
    expect(await count(cond("full_name", "not_equals", LONG))).toBe(6);
  });
});

describe("numbers", () => {
  it("rejects numbers too large for the index", async () => {
    const id = await seedCustomers();
    const res = await call(records.POST, { method: "POST", params: { id }, json: { data: { full_name: "Big", plan: "Free", lifetime_value: "1e20" } } });
    expect(res.status).toBe(400);
    expect(res.data.details.fields.lifetime_value).toMatch(/too large/);
  });
});

describe("setAllIndexes helper", () => {
  it("turns indexes off and on", async () => {
    const id = await seedCustomers();
    await setAllIndexes(id, false);
    expect((await getColumns(id)).every((c: { indexStatus: string }) => c.indexStatus === "none")).toBe(true);
    await setAllIndexes(id, true);
    await runPendingJobs();
    expect((await col(id, "plan")).indexStatus).toBe("ready");
  });
});
