import "server-only";
// Tenant checks. A database belongs to one workspace, and columns, rows, views, indexes and runs are
// reached through it, so checking the database (or the run's workspace) scopes everything.
// Anything in another workspace answers 404, the same as something that doesn't exist, so ids of
// other tenants' data can't be probed.
import { and, eq } from "drizzle-orm";
import { actionRuns, databases, views } from "@/db/schema";
import type { Auth } from "./auth";
import { db } from "./db";
import { notFound } from "./errors";

export async function assertDatabase(auth: Auth, databaseId: number): Promise<void> {
  const [row] = await db()
    .select({ id: databases.id })
    .from(databases)
    .where(and(eq(databases.id, databaseId), eq(databases.workspaceId, auth.workspaceId)));
  if (!row) throw notFound("Database not found");
}

/** Checks a view and returns its database id. */
export async function assertView(auth: Auth, viewId: number): Promise<number> {
  const [row] = await db()
    .select({ databaseId: views.databaseId })
    .from(views)
    .innerJoin(databases, eq(databases.id, views.databaseId))
    .where(and(eq(views.id, viewId), eq(databases.workspaceId, auth.workspaceId)));
  if (!row) throw notFound("View not found");
  return row.databaseId;
}

export async function assertRun(auth: Auth, runId: number): Promise<void> {
  const [row] = await db()
    .select({ id: actionRuns.id })
    .from(actionRuns)
    .where(and(eq(actionRuns.id, runId), eq(actionRuns.workspaceId, auth.workspaceId)));
  if (!row) throw notFound("Run not found");
}
