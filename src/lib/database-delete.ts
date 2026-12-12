import "server-only";
// Deleting a database source with everything under it, refused (409) when the database or one of its views
// has actions. The steps are the chain in src/lib/database-delete-chain.ts; this file gives it a MySQL store
// and runs it in one transaction, so a refusal or a failure leaves nothing half-deleted.
import { and, count, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { actionRuns, columns, databases, emailTemplates, jobs, recordIndex, records, viewCellValues, viewColumns, viewForms, views } from "@/db/schema";
import { buildDeleteDatabaseChain, newDeleteContext, type DeleteDatabaseStore, type DeleteDatabaseSummary } from "./database-delete-chain";
import { db, type Tx } from "./db";

type Affected = [{ affectedRows: number }];
const affected = (res: unknown) => Number((res as Affected)[0]?.affectedRows ?? 0);

export function mysqlDeleteStore(tx: Tx): DeleteDatabaseStore {
  return {
    async lockDatabase(databaseId) {
      // FOR UPDATE also holds back new actions: inserting an action_runs row checks its database row.
      const [row] = await tx.select({ id: databases.id, name: databases.name }).from(databases).where(eq(databases.id, databaseId)).for("update");
      return row ?? null;
    },

    listViews(databaseId) {
      return tx.select({ id: views.id, name: views.name, parentViewId: views.parentViewId }).from(views).where(eq(views.databaseId, databaseId)).orderBy(views.id);
    },

    async countDatabaseActions(databaseId) {
      const [row] = await tx
        .select({ n: count() })
        .from(actionRuns)
        .where(and(eq(actionRuns.databaseId, databaseId), isNull(actionRuns.viewId)));
      return Number(row?.n ?? 0);
    },

    async countViewActions(viewIds) {
      const rows = await tx
        .select({ viewId: actionRuns.viewId, n: count() })
        .from(actionRuns)
        .where(inArray(actionRuns.viewId, viewIds))
        .groupBy(actionRuns.viewId);
      return rows.map((r) => ({ viewId: Number(r.viewId), actions: Number(r.n) }));
    },

    async unlinkViewSteps(viewIds) {
      return affected(await tx.update(views).set({ parentViewId: null }).where(inArray(views.parentViewId, viewIds)));
    },

    async deleteViews(viewIds) {
      const colIds = tx.select({ id: viewColumns.id }).from(viewColumns).where(inArray(viewColumns.viewId, viewIds));
      const cellValues = affected(await tx.delete(viewCellValues).where(inArray(viewCellValues.columnId, colIds)));
      const templates = affected(await tx.delete(emailTemplates).where(inArray(emailTemplates.viewId, viewIds)));
      const forms = affected(await tx.delete(viewForms).where(inArray(viewForms.viewId, viewIds)));
      const cols = affected(await tx.delete(viewColumns).where(inArray(viewColumns.viewId, viewIds)));
      const deletedViews = affected(await tx.delete(views).where(inArray(views.id, viewIds)));
      return { views: deletedViews, viewColumns: cols, cellValues, forms, templates };
    },

    async deleteRowsAndColumns(databaseId) {
      const colIds = (await tx.select({ id: columns.id }).from(columns).where(eq(columns.databaseId, databaseId))).map((c) => c.id);
      if (colIds.length) {
        await tx
          .delete(jobs)
          .where(and(eq(jobs.type, "index.build"), ne(jobs.status, "running"), inArray(sql`CAST(JSON_EXTRACT(${jobs.payload}, '$.columnId') AS UNSIGNED)`, colIds)));
        await tx.delete(recordIndex).where(inArray(recordIndex.columnId, colIds));
      }
      const deletedRecords = affected(await tx.delete(records).where(eq(records.databaseId, databaseId)));
      const deletedColumns = affected(await tx.delete(columns).where(eq(columns.databaseId, databaseId)));
      return { records: deletedRecords, columns: deletedColumns };
    },

    async deleteDatabase(databaseId) {
      await tx.delete(databases).where(eq(databases.id, databaseId));
    },
  };
}

/** Runs the delete chain for the database in one transaction and says what was deleted. */
export async function deleteDatabaseWithData(databaseId: number): Promise<{ deleted: DeleteDatabaseSummary }> {
  return db().transaction(async (tx) => {
    const ctx = newDeleteContext(databaseId, mysqlDeleteStore(tx));
    await buildDeleteDatabaseChain().handle(ctx);
    return { deleted: ctx.deleted };
  });
}
