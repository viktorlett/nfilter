import { describe, expect, it } from "vitest";
import * as views from "@/app/api/databases/[id]/views/route";
import * as view from "@/app/api/views/[viewId]/route";
import * as database from "@/app/api/databases/[id]/route";
import { and, call, cond } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

describe("saved views", () => {
  it("creates many views per database and lists them", async () => {
    const id = await seedCustomers();
    for (const name of ["Pro", "Hanoi"]) {
      const res = await call(views.POST, { method: "POST", params: { id }, json: { name, filter: and(cond("plan", "equals", name)), sorts: [] } });
      expect(res.status).toBe(201);
    }
    const list = await call(views.GET, { params: { id } });
    expect(list.data.map((v: { name: string }) => v.name)).toEqual(["Pro", "Hanoi"]);
    expect((await call(database.GET, { params: { id } })).data.views).toHaveLength(2);
  });

  it("rejects views whose filter or sort references unknown columns", async () => {
    const id = await seedCustomers();
    const badFilter = await call(views.POST, { method: "POST", params: { id }, json: { name: "X", filter: and(cond("zzz", "equals", "1")), sorts: [] } });
    expect(badFilter.status).toBe(400);
    const badSort = await call(views.POST, { method: "POST", params: { id }, json: { name: "X", filter: and(), sorts: [{ columnKey: "zzz", direction: "asc" }] } });
    expect(badSort.status).toBe(400);
    const noName = await call(views.POST, { method: "POST", params: { id }, json: { name: " ", filter: and(), sorts: [] } });
    expect(noName.status).toBe(400);
  });

  it("updates name, filter and sorts, then deletes", async () => {
    const id = await seedCustomers();
    const created = await call(views.POST, { method: "POST", params: { id }, json: { name: "A", filter: and(), sorts: [] } });
    const viewId = created.data.id;
    const updated = await call(view.PATCH, {
      method: "PATCH",
      params: { viewId },
      json: { name: "B", filter: and(cond("subscribed", "is_true")), sorts: [{ columnKey: "plan", direction: "desc" }] },
    });
    expect(updated.data).toMatchObject({ name: "B", sorts: [{ columnKey: "plan", direction: "desc" }] });
    expect(updated.data.filter.children).toHaveLength(1);

    expect((await call(view.DELETE, { method: "DELETE", params: { viewId } })).status).toBe(204);
    expect((await call(view.GET, { params: { viewId } })).status).toBe(404);
  });
});
