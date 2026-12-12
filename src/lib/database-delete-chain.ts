// Deleting a database source, as a Chain of Responsibility. Pure: every read and write goes through a
// DeleteDatabaseStore, so the chain can be unit tested with a fake store; src/lib/database-delete.ts gives
// the MySQL store and runs the chain in one transaction.
//
// Order: load (and lock) the database and its views -> guards note what blocks the delete (actions of the
// database, actions of its views) -> refuse with 409 if anything does -> unlink view-to-view steps ->
// delete the views with their own data -> delete rows, columns and index rows -> delete the database.
import { ChainHandler, linkChain } from "./chain";
import { HttpError, notFound } from "./errors";
import { isUuid } from "./uuid";

export interface DeleteViewRef {
  id: string;
  name: string;
  parentViewId: string | null;
}

export interface DeletedViewData {
  views: number;
  viewColumns: number;
  cellValues: number;
  forms: number;
  templates: number;
}

export interface DeletedRowData {
  records: number;
  columns: number;
}

/** Everything the chain reads and writes. Each method runs inside the caller's transaction. */
export interface DeleteDatabaseStore {
  /** The database, locked until the transaction ends; null when it doesn't exist. */
  lockDatabase(databaseId: string): Promise<{ id: string; name: string } | null>;
  listViews(databaseId: string): Promise<DeleteViewRef[]>;
  /** Actions (saved or sent) of the database that no view owns. */
  countDatabaseActions(databaseId: string): Promise<number>;
  /** Actions (saved or sent) of each of these views; views without any may be left out. */
  countViewActions(viewIds: string[]): Promise<{ viewId: string; actions: number }[]>;
  /** Clears the "made from" link of every view that is a next step of one of these views; returns how many. */
  unlinkViewSteps(viewIds: string[]): Promise<number>;
  /** Deletes the views with their columns, cell values, forms and view templates. */
  deleteViews(viewIds: string[]): Promise<DeletedViewData>;
  /** Deletes the database's rows, columns, lookup index rows and pending index jobs. */
  deleteRowsAndColumns(databaseId: string): Promise<DeletedRowData>;
  deleteDatabase(databaseId: string): Promise<void>;
}

export type DeleteBlocker = { kind: "database"; actions: number } | { kind: "view"; viewId: string; name: string; actions: number };

export interface DeleteDatabaseSummary extends DeletedViewData, DeletedRowData {
  /** View-to-view ("next step") links that were cleared. */
  viewLinks: number;
}

export interface DeleteDatabaseContext {
  databaseId: string;
  store: DeleteDatabaseStore;
  database: { id: string; name: string } | null;
  views: DeleteViewRef[];
  blockers: DeleteBlocker[];
  deleted: DeleteDatabaseSummary;
}

export function newDeleteContext(databaseId: string, store: DeleteDatabaseStore): DeleteDatabaseContext {
  return {
    databaseId,
    store,
    database: null,
    views: [],
    blockers: [],
    deleted: { views: 0, viewLinks: 0, viewColumns: 0, cellValues: 0, forms: 0, templates: 0, records: 0, columns: 0 },
  };
}

type Handler = ChainHandler<DeleteDatabaseContext>;
const viewIds = (ctx: DeleteDatabaseContext) => ctx.views.map((v) => v.id);

/** Loads and locks the database (404 when missing) and lists its views for the handlers after it. */
export class LoadDatabaseHandler extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "load-database";
  protected async process(ctx: DeleteDatabaseContext) {
    ctx.database = await ctx.store.lockDatabase(ctx.databaseId);
    if (!ctx.database) throw notFound("Database not found");
    ctx.views = await ctx.store.listViews(ctx.databaseId);
  }
}

/** Notes actions that belong to the database itself. */
export class DatabaseActionsGuard extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "database-actions-guard";
  protected async process(ctx: DeleteDatabaseContext) {
    const actions = await ctx.store.countDatabaseActions(ctx.databaseId);
    if (actions > 0) ctx.blockers.push({ kind: "database", actions });
  }
}

/** Notes every view of the database that has actions. */
export class ViewActionsGuard extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "view-actions-guard";
  protected async process(ctx: DeleteDatabaseContext) {
    if (!ctx.views.length) return;
    const counts = new Map((await ctx.store.countViewActions(viewIds(ctx))).map((c) => [c.viewId, c.actions]));
    for (const v of ctx.views) {
      const actions = counts.get(v.id) ?? 0;
      if (actions > 0) ctx.blockers.push({ kind: "view", viewId: v.id, name: v.name, actions });
    }
  }
}

/** Stops the chain with a 409 naming everything that blocks the delete. Nothing has been written yet. */
export class RefuseIfBlockedHandler extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "refuse-if-blocked";
  protected async process(ctx: DeleteDatabaseContext) {
    if (!ctx.blockers.length) return;
    throw new HttpError(409, blockedMessage(ctx.database?.name ?? "", ctx.blockers), { reason: "has_actions", blockers: ctx.blockers });
  }
}

/** Clears view-to-view links first, so no view is left pointing at one that is being deleted. */
export class UnlinkViewStepsHandler extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "unlink-view-steps";
  protected async process(ctx: DeleteDatabaseContext) {
    if (ctx.views.length) ctx.deleted.viewLinks = await ctx.store.unlinkViewSteps(viewIds(ctx));
  }
}

/** Deletes every view with its own columns, values, forms and templates. */
export class DeleteViewsHandler extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "delete-views";
  protected async process(ctx: DeleteDatabaseContext) {
    if (ctx.views.length) Object.assign(ctx.deleted, await ctx.store.deleteViews(viewIds(ctx)));
  }
}

/** Deletes the rows, columns and lookup index of the database. */
export class DeleteRowsAndColumnsHandler extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "delete-rows-and-columns";
  protected async process(ctx: DeleteDatabaseContext) {
    Object.assign(ctx.deleted, await ctx.store.deleteRowsAndColumns(ctx.databaseId));
  }
}

export class DeleteDatabaseHandler extends ChainHandler<DeleteDatabaseContext> {
  readonly name = "delete-database";
  protected async process(ctx: DeleteDatabaseContext) {
    await ctx.store.deleteDatabase(ctx.databaseId);
  }
}

/** The chain the DELETE route runs: checks first, then deletes from the leaves up to the database. */
export function buildDeleteDatabaseChain(): Handler {
  return linkChain<DeleteDatabaseContext>([
    new LoadDatabaseHandler(),
    new DatabaseActionsGuard(),
    new ViewActionsGuard(),
    new RefuseIfBlockedHandler(),
    new UnlinkViewStepsHandler(),
    new DeleteViewsHandler(),
    new DeleteRowsAndColumnsHandler(),
    new DeleteDatabaseHandler(),
  ]);
}

const actionsText = (n: number) => `${n} action${n === 1 ? "" : "s"}`;

/** The 409 message: names the database and each view that has actions. */
export function blockedMessage(databaseName: string, blockers: DeleteBlocker[]): string {
  const parts = blockers.map((b) => (b.kind === "database" ? `the database itself has ${actionsText(b.actions)}` : `view “${b.name}” has ${actionsText(b.actions)}`));
  return `Can't delete “${databaseName}”: ${parts.join(", ")}. A database source with actions can't be deleted.`;
}

/** The blockers in a 409 response's details, checked, for the UI to show in the user's language; [] for anything else. */
export function parseDeleteBlockers(details: unknown): DeleteBlocker[] {
  const list = (details as { blockers?: unknown } | null)?.blockers;
  if (!Array.isArray(list)) return [];
  const out: DeleteBlocker[] = [];
  for (const b of list as Record<string, unknown>[]) {
    const actions = Number(b?.actions);
    if (!Number.isInteger(actions) || actions <= 0) continue;
    if (b.kind === "database") out.push({ kind: "database", actions });
    else if (b.kind === "view" && typeof b.name === "string" && isUuid(b.viewId)) out.push({ kind: "view", viewId: b.viewId, name: b.name, actions });
  }
  return out;
}
