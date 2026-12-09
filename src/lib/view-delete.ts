import "server-only";
// Deleting a view with everything that belongs to it: its own columns and their values, forms (and so their
// webhook tokens), view templates, saved and sent actions with their messages, and those actions' jobs.
// Database rows, database columns, other views and workspace-wide templates are never touched.
import { and, count, eq, inArray, sql } from "drizzle-orm";
import { actionMessages, actionRuns, emailTemplates, jobs, viewCellValues, viewColumns, viewForms, views } from "@/db/schema";
import { db } from "./db";
import { conflict, notFound } from "./errors";

export interface ViewImpact {
  viewColumns: number;
  cellValues: number;
  forms: number;
  templates: number;
  drafts: number;
  runs: number;
  messages: number;
  /** Sends still queued or running: the view can't be deleted until they finish. */
  activeRuns: number;
  /** Views made as next steps of this one: they are kept, with their own columns and filter. */
  childViews: number;
}

type Db = Pick<ReturnType<typeof db>, "select">;

async function countOf(q: Promise<{ n: number }[]>): Promise<number> {
  const [row] = await q;
  return Number(row?.n ?? 0);
}

async function impact(tx: Db, viewId: number): Promise<ViewImpact> {
  const runsOf = tx.select({ id: actionRuns.id }).from(actionRuns).where(eq(actionRuns.viewId, viewId));
  const colsOf = tx.select({ id: viewColumns.id }).from(viewColumns).where(eq(viewColumns.viewId, viewId));
  const [vc, cv, forms, templates, drafts, runs, messages, active, children] = await Promise.all([
    countOf(tx.select({ n: count() }).from(viewColumns).where(eq(viewColumns.viewId, viewId))),
    countOf(tx.select({ n: count() }).from(viewCellValues).where(inArray(viewCellValues.columnId, colsOf))),
    countOf(tx.select({ n: count() }).from(viewForms).where(eq(viewForms.viewId, viewId))),
    countOf(tx.select({ n: count() }).from(emailTemplates).where(eq(emailTemplates.viewId, viewId))),
    countOf(tx.select({ n: count() }).from(actionRuns).where(and(eq(actionRuns.viewId, viewId), eq(actionRuns.status, "draft")))),
    countOf(tx.select({ n: count() }).from(actionRuns).where(and(eq(actionRuns.viewId, viewId), sql`${actionRuns.status} <> 'draft'`))),
    countOf(tx.select({ n: count() }).from(actionMessages).where(inArray(actionMessages.runId, runsOf))),
    countOf(tx.select({ n: count() }).from(actionRuns).where(and(eq(actionRuns.viewId, viewId), inArray(actionRuns.status, ["queued", "running"])))),
    countOf(tx.select({ n: count() }).from(views).where(eq(views.parentViewId, viewId))),
  ]);
  return { viewColumns: vc, cellValues: cv, forms, templates, drafts, runs, messages, activeRuns: active, childViews: children };
}

/** What deleting the view would remove. */
export async function viewImpact(viewId: number): Promise<ViewImpact> {
  return impact(db(), viewId);
}

/**
 * Deletes the view and everything that belongs to it in one transaction, and says what was deleted.
 * Refused (409) while one of its sends is queued or running, so a send never loses its view half way.
 */
export async function deleteViewWithData(viewId: number): Promise<{ deleted: Omit<ViewImpact, "activeRuns" | "childViews"> }> {
  return db().transaction(async (tx) => {
    // Lock the view row, so two deletes (or a delete and a new send) don't interleave.
    const [view] = await tx.select({ id: views.id }).from(views).where(eq(views.id, viewId)).for("update");
    if (!view) throw notFound("View not found");
    // Next-step views are kept: the foreign key clears their parent_view_id.
    const { activeRuns, childViews: _kept, ...deleted } = await impact(tx, viewId);
    if (activeRuns > 0) throw conflict("This view has a send in progress. Wait until it finishes, then delete the view.");

    const runIds = (await tx.select({ id: actionRuns.id }).from(actionRuns).where(eq(actionRuns.viewId, viewId))).map((r) => r.id);
    if (runIds.length) {
      await tx.delete(jobs).where(and(eq(jobs.type, "action.run"), inArray(sql`CAST(JSON_EXTRACT(${jobs.payload}, '$.runId') AS UNSIGNED)`, runIds)));
      await tx.delete(actionMessages).where(inArray(actionMessages.runId, runIds));
      await tx.delete(actionRuns).where(inArray(actionRuns.id, runIds));
    }
    await tx.delete(emailTemplates).where(eq(emailTemplates.viewId, viewId));
    await tx.delete(viewForms).where(eq(viewForms.viewId, viewId));
    const colIds = (await tx.select({ id: viewColumns.id }).from(viewColumns).where(eq(viewColumns.viewId, viewId))).map((c) => c.id);
    if (colIds.length) await tx.delete(viewCellValues).where(inArray(viewCellValues.columnId, colIds));
    await tx.delete(viewColumns).where(eq(viewColumns.viewId, viewId));
    await tx.delete(views).where(eq(views.id, viewId));
    return { deleted };
  });
}
