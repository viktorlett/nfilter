import { describe, expect, it } from "vitest";
import { tid } from "../helpers/ids";
import { ChainHandler, linkChain } from "@/lib/chain";
import {
  blockedMessage,
  buildDeleteDatabaseChain,
  DatabaseActionsGuard,
  newDeleteContext,
  parseDeleteBlockers,
  ViewActionsGuard,
  type DeleteDatabaseStore,
  type DeleteViewRef,
} from "@/lib/database-delete-chain";
import { HttpError } from "@/lib/errors";

class Step extends ChainHandler<string[]> {
  constructor(
    readonly name: string,
    private fail = false,
  ) {
    super();
  }
  protected async process(log: string[]) {
    log.push(this.name);
    if (this.fail) throw new Error(`${this.name} failed`);
  }
}

describe("ChainHandler", () => {
  it("runs handlers in the order they are linked", async () => {
    const a = new Step("a");
    a.setNext(new Step("b")).setNext(new Step("c"));
    const log: string[] = [];
    await a.handle(log);
    expect(log).toEqual(["a", "b", "c"]);
    expect(a.names()).toEqual(["a", "b", "c"]);
  });

  it("stops at a handler that throws", async () => {
    const log: string[] = [];
    await expect(linkChain([new Step("a"), new Step("b", true), new Step("c")]).handle(log)).rejects.toThrow("b failed");
    expect(log).toEqual(["a", "b"]);
  });

  it("refuses an empty chain", () => {
    expect(() => linkChain<string[]>([])).toThrow();
  });
});

/** An in-memory store that records every call, so the tests see what the chain read and wrote. */
function fakeStore(opts: { exists?: boolean; views?: DeleteViewRef[]; dbActions?: number; viewActions?: Record<number, number> } = {}) {
  const calls: string[] = [];
  const views = opts.views ?? [];
  const store: DeleteDatabaseStore = {
    async lockDatabase(id) {
      calls.push("lockDatabase");
      return opts.exists === false ? null : { id, name: "Customers" };
    },
    async listViews() {
      calls.push("listViews");
      return views;
    },
    async countDatabaseActions() {
      calls.push("countDatabaseActions");
      return opts.dbActions ?? 0;
    },
    async countViewActions(ids) {
      calls.push(`countViewActions:${ids.join(",")}`);
      return Object.entries(opts.viewActions ?? {}).map(([viewId, actions]) => ({ viewId: tid(Number(viewId)), actions }));
    },
    async unlinkViewSteps(ids) {
      calls.push(`unlinkViewSteps:${ids.join(",")}`);
      return views.filter((v) => v.parentViewId !== null && ids.includes(v.parentViewId)).length;
    },
    async deleteViews(ids) {
      calls.push(`deleteViews:${ids.join(",")}`);
      return { views: ids.length, viewColumns: 2, cellValues: 3, forms: 1, templates: 1 };
    },
    async deleteRowsAndColumns() {
      calls.push("deleteRowsAndColumns");
      return { records: 5, columns: 8 };
    },
    async deleteDatabase() {
      calls.push("deleteDatabase");
    },
  };
  return { store, calls };
}

const WRITES = /^(unlinkViewSteps|deleteViews|deleteRowsAndColumns|deleteDatabase)/;
const VIEWS: DeleteViewRef[] = [
  { id: tid(1), name: "Pro", parentViewId: null },
  { id: tid(2), name: "Pro step", parentViewId: tid(1) },
  { id: tid(3), name: "Other", parentViewId: null },
];

async function run(store: DeleteDatabaseStore) {
  const ctx = newDeleteContext(tid(7), store);
  await buildDeleteDatabaseChain().handle(ctx);
  return ctx;
}

async function refusal(store: DeleteDatabaseStore): Promise<HttpError> {
  const e = await run(store).then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(HttpError);
  return e as HttpError;
}

describe("delete database chain", () => {
  it("checks first, then deletes from the leaves up to the database", () => {
    expect(buildDeleteDatabaseChain().names()).toEqual([
      "load-database",
      "database-actions-guard",
      "view-actions-guard",
      "refuse-if-blocked",
      "unlink-view-steps",
      "delete-views",
      "delete-rows-and-columns",
      "delete-database",
    ]);
  });

  it("deletes the views, their view-to-view links, rows, columns and the database", async () => {
    const { store, calls } = fakeStore({ views: VIEWS });
    const ctx = await run(store);
    expect(calls).toEqual([
      "lockDatabase",
      "listViews",
      "countDatabaseActions",
      `countViewActions:${[1, 2, 3].map(tid).join(",")}`,
      `unlinkViewSteps:${[1, 2, 3].map(tid).join(",")}`,
      `deleteViews:${[1, 2, 3].map(tid).join(",")}`,
      "deleteRowsAndColumns",
      "deleteDatabase",
    ]);
    expect(ctx.blockers).toEqual([]);
    expect(ctx.deleted).toEqual({ views: 3, viewLinks: 1, viewColumns: 2, cellValues: 3, forms: 1, templates: 1, records: 5, columns: 8 });
  });

  it("skips the view steps for a database without views", async () => {
    const { store, calls } = fakeStore();
    const ctx = await run(store);
    expect(calls).toEqual(["lockDatabase", "listViews", "countDatabaseActions", "deleteRowsAndColumns", "deleteDatabase"]);
    expect(ctx.deleted).toMatchObject({ views: 0, viewLinks: 0, records: 5, columns: 8 });
  });

  it("answers 404 for a missing database and writes nothing", async () => {
    const { store, calls } = fakeStore({ exists: false, views: VIEWS });
    expect((await refusal(store)).status).toBe(404);
    expect(calls).toEqual(["lockDatabase"]);
  });

  it("refuses with 409 when the database itself has actions, and writes nothing", async () => {
    const { store, calls } = fakeStore({ views: VIEWS, dbActions: 2 });
    const e = await refusal(store);
    expect(e.status).toBe(409);
    expect(e.message).toBe("Can't delete “Customers”: the database itself has 2 actions. A database source with actions can't be deleted.");
    expect(e.details).toEqual({ reason: "has_actions", blockers: [{ kind: "database", actions: 2 }] });
    expect(calls.filter((c) => WRITES.test(c))).toEqual([]);
  });

  it("refuses with 409 naming each view that has actions, and writes nothing", async () => {
    const { store, calls } = fakeStore({ views: VIEWS, viewActions: { 2: 1, 3: 4 } });
    const e = await refusal(store);
    expect(e.status).toBe(409);
    expect(e.message).toContain("view “Pro step” has 1 action, view “Other” has 4 actions");
    expect(e.details).toEqual({
      reason: "has_actions",
      blockers: [
        { kind: "view", viewId: tid(2), name: "Pro step", actions: 1 },
        { kind: "view", viewId: tid(3), name: "Other", actions: 4 },
      ],
    });
    expect(calls.filter((c) => WRITES.test(c))).toEqual([]);
  });

  it("lists database and view blockers together", async () => {
    const { store } = fakeStore({ views: VIEWS, dbActions: 1, viewActions: { 1: 1 } });
    expect((await refusal(store)).message).toBe(
      "Can't delete “Customers”: the database itself has 1 action, view “Pro” has 1 action. A database source with actions can't be deleted.",
    );
  });

  it("guards only note blockers; the refusal comes from refuse-if-blocked", async () => {
    const { store } = fakeStore({ views: VIEWS, dbActions: 3, viewActions: { 1: 2 } });
    const ctx = newDeleteContext(tid(7), store);
    ctx.views = VIEWS;
    await new DatabaseActionsGuard().handle(ctx);
    await new ViewActionsGuard().handle(ctx);
    expect(ctx.blockers).toEqual([
      { kind: "database", actions: 3 },
      { kind: "view", viewId: tid(1), name: "Pro", actions: 2 },
    ]);
  });
});

describe("blockedMessage", () => {
  it("names the database and every blocker", () => {
    expect(blockedMessage("CRM", [{ kind: "view", viewId: tid(1), name: "VIP", actions: 1 }])).toBe(
      "Can't delete “CRM”: view “VIP” has 1 action. A database source with actions can't be deleted.",
    );
  });
});

describe("parseDeleteBlockers", () => {
  it("keeps well-formed blockers", () => {
    const blockers = [
      { kind: "database", actions: 2 },
      { kind: "view", viewId: tid(4), name: "VIP", actions: 1 },
    ];
    expect(parseDeleteBlockers({ reason: "has_actions", blockers })).toEqual(blockers);
  });

  it.each([
    ["no details", undefined],
    ["null", null],
    ["no blockers", { reason: "x" }],
    ["blockers not a list", { blockers: "x" }],
  ])("returns [] for %s", (_label, details) => {
    expect(parseDeleteBlockers(details)).toEqual([]);
  });

  it("drops malformed entries", () => {
    expect(
      parseDeleteBlockers({
        blockers: [{ kind: "database", actions: 0 }, { kind: "view", name: "x", actions: 1 }, { kind: "other", actions: 1 }, null, { kind: "view", viewId: tid(1), name: "ok", actions: 2 }],
      }),
    ).toEqual([{ kind: "view", viewId: tid(1), name: "ok", actions: 2 }]);
  });
});
