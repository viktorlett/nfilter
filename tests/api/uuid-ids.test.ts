// Ids are UUIDv7 made by the app (src/lib/uuid.ts), stored as BINARY(16) and shown as 36-character strings.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as database from "@/app/api/databases/[id]/route";
import * as views from "@/app/api/databases/[id]/views/route";
import * as query from "@/app/api/databases/[id]/records/query/route";
import * as bulkDelete from "@/app/api/databases/[id]/records/delete/route";
import * as columnIndex from "@/app/api/databases/[id]/columns/[columnId]/index/route";
import * as templates from "@/app/api/templates/route";
import * as switchWs from "@/app/api/auth/workspace/route";
import * as runs from "@/app/api/runs/route";
import { jobs } from "@/db/schema";
import { db } from "@/lib/db";
import { enqueue, getJob } from "@/lib/jobs";
import { insertRecords } from "@/lib/repo";
import { uuidv7Time } from "@/lib/uuid";
import { runPendingJobs } from "@/lib/worker";
import { testUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { MISSING_ID } from "../helpers/ids";
import { and, call } from "../helpers/http";

const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("UUID ids", () => {
  it("gives every new row a lowercase UUIDv7, also users and workspaces", async () => {
    const id = await seedCustomers();
    const detail = (await call(database.GET, { params: { id } })).data;
    const view = (await call(views.POST, { method: "POST", params: { id }, json: { name: "All", filter: and(), sorts: [] } })).data;
    const rows = (await call(query.POST, { method: "POST", params: { id }, json: {} })).data.records;
    const all = [id, testUser().userId, testUser().workspaceId, view.id, ...detail.columns.map((c: { id: string }) => c.id), ...rows.map((r: { id: string }) => r.id)];
    for (const x of all) expect(x).toMatch(V7);
    expect(new Set(all).size).toBe(all.length);
    expect(Math.abs(uuidv7Time(id) - Date.now())).toBeLessThan(60_000);
  });

  it("accepts an id in capitals in the URL and answers with the lowercase id", async () => {
    const id = await seedCustomers();
    const res = await call(database.GET, { params: { id: id.toUpperCase() } });
    expect(res.status).toBe(200);
    expect(res.data.id).toBe(id);
  });

  it("keeps rows in the order they were added, past one insert batch", async () => {
    const id = await seedCustomers();
    await insertRecords(id, Array.from({ length: 1200 }, (_, i) => ({ full_name: `Row ${i}`, plan: "Free" })));
    const names: string[] = [];
    for (const page of [1, 2, 3]) {
      const res = await call(query.POST, { method: "POST", params: { id }, json: { page, pageSize: 500, includeTotal: false } });
      names.push(...res.data.records.map((r: { data: { full_name: string } }) => r.data.full_name));
    }
    expect(names.slice(5)).toEqual(Array.from({ length: 1200 }, (_, i) => `Row ${i}`));
  });

  it("answers 400 for ids in request bodies and query strings that aren't UUIDs", async () => {
    const id = await seedCustomers();
    const bad = async (res: Promise<{ status: number; data: { error: string } }>) => {
      const r = await res;
      expect(r.status).toBe(400);
      return r.data.error;
    };
    expect(await bad(call(query.POST, { method: "POST", params: { id }, json: { viewId: 1 } }))).toMatch(/viewId/);
    expect(await bad(call(bulkDelete.POST, { method: "POST", params: { id }, json: { ids: ["1"] } }))).toMatch(/ids/);
    expect(await bad(call(templates.POST, { method: "POST", json: { name: "T", channel: "sms", body: "x", viewId: 3 } }))).toMatch(/viewId/);
    expect(await bad(call(switchWs.POST, { method: "POST", json: { workspaceId: 1 } }))).toMatch(/workspaceId/);
    expect(await bad(call(runs.GET, { url: "/?viewId=12" }))).toMatch(/view id/);
    expect(await bad(call(templates.GET, { url: "/?viewId=12" }))).toMatch(/view id/);
    // A valid id that isn't there is not found, not a bad request.
    expect((await call(query.POST, { method: "POST", params: { id }, json: { viewId: MISSING_ID } })).status).toBe(404);
  });

  it("puts UUID strings in job payloads, and a job without a valid id fails instead of running", async () => {
    const id = await seedCustomers();
    const col = (await call(database.GET, { params: { id } })).data.columns.find((c: { key: string }) => c.key === "plan");
    expect((await call(columnIndex.PUT, { method: "PUT", params: { id, columnId: col.id } })).status).toBe(200);
    const [job] = await db().select().from(jobs).where(eq(jobs.type, "index.build"));
    expect(job.payload).toEqual({ columnId: col.id });
    await runPendingJobs();
    expect((await call(database.GET, { params: { id } })).data.columns.find((c: { key: string }) => c.key === "plan").indexStatus).toBe("ready");

    const old = await enqueue("index.build", { columnId: 7 }, { maxAttempts: 1 }); // an integer id from before the switch
    await runPendingJobs();
    expect(await getJob(old)).toMatchObject({ status: "failed", error: "columnId is not a valid id" });
  });
});
