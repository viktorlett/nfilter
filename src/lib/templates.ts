import "server-only";
// Saved message templates (email, SMS, WhatsApp) for a workspace or for one view.
import { and, asc, eq, isNull, or, type SQL } from "drizzle-orm";
import { emailTemplates, viewForms, views } from "@/db/schema";
import { db } from "./db";
import { badRequest, notFound } from "./errors";
import { formPlaceholders } from "./forms";
import { getColumns, getView } from "./repo";
import { isBlank, isHtml, sanitizeEmailHtml } from "./rich-text";
import { unknownPlaceholders } from "./template";
import type { Channel, MessageTemplate } from "./types";

type Row = typeof emailTemplates.$inferSelect;

/** A rich-text email body is stored sanitized; SMS and WhatsApp bodies are plain text. */
function cleanBody(channel: Channel, body: string): string {
  const clean = channel === "email" && isHtml(body) ? sanitizeEmailHtml(body) : body;
  if (isBlank(clean)) throw badRequest("Message is required");
  return clean;
}

const select = () =>
  db()
    .select({ t: emailTemplates, viewName: views.name, databaseId: views.databaseId, formName: viewForms.name })
    .from(emailTemplates)
    .leftJoin(views, eq(views.id, emailTemplates.viewId))
    .leftJoin(viewForms, eq(viewForms.id, emailTemplates.formId));

const toTemplate = (r: { t: Row; viewName: string | null; databaseId: string | null; formName: string | null }): MessageTemplate => ({
  id: r.t.id,
  viewId: r.t.viewId,
  formId: r.t.formId,
  formName: r.formName,
  name: r.t.name,
  channel: r.t.channel,
  subject: r.t.channel === "email" ? r.t.subject : null,
  body: r.t.body,
  createdAt: r.t.createdAt,
  updatedAt: r.t.updatedAt,
  viewName: r.viewName,
  databaseId: r.databaseId,
});

/** The workspace's templates; with a view, only the workspace-wide ones and that view's. */
export async function listTemplates(workspaceId: string, viewId?: string): Promise<MessageTemplate[]> {
  const scope: SQL | undefined = viewId ? or(isNull(emailTemplates.viewId), eq(emailTemplates.viewId, viewId)) : undefined;
  const rows = await select()
    .where(and(eq(emailTemplates.workspaceId, workspaceId), scope))
    .orderBy(asc(emailTemplates.name), asc(emailTemplates.id));
  return rows.map(toTemplate);
}

export async function getTemplate(workspaceId: string, id: string): Promise<MessageTemplate> {
  const [row] = await select().where(and(eq(emailTemplates.id, id), eq(emailTemplates.workspaceId, workspaceId)));
  if (!row) throw notFound("Template not found");
  return toTemplate(row);
}

/**
 * A view template may only use that view's placeholders (database columns, view columns, form links), the
 * same rule a send applies. Workspace templates can't be checked against columns until they are used.
 */
async function checkPlaceholders(viewId: string | null, subject: string | null | undefined, body: string) {
  if (!viewId) return;
  const view = await getView(viewId);
  const known = [...(await getColumns(view.databaseId)), ...view.columns].map((c) => c.key).concat(formPlaceholders(view.forms));
  const unknown = unknownPlaceholders(known, subject, body);
  if (unknown.length) throw badRequest(`Unknown placeholder(s): ${unknown.map((k) => `{{${k}}}`).join(", ")}`);
}

/** A template links only a form of its own view. */
async function checkForm(viewId: string | null, formId: string | null) {
  if (!formId) return;
  if (!viewId) throw badRequest("Only a template saved for a view can link a form");
  const view = await getView(viewId);
  if (!view.forms.some((f) => f.id === formId)) throw badRequest("That form isn't linked to this view");
}

async function checkName(workspaceId: string, viewId: string | null, name: string, exceptId?: string) {
  const same = await db()
    .select({ id: emailTemplates.id, name: emailTemplates.name })
    .from(emailTemplates)
    .where(and(eq(emailTemplates.workspaceId, workspaceId), viewId ? eq(emailTemplates.viewId, viewId) : isNull(emailTemplates.viewId)));
  if (same.some((t) => t.id !== exceptId && t.name.toLowerCase() === name.toLowerCase())) {
    throw badRequest(`A template named "${name}" already exists ${viewId ? "for this view" : "in this workspace"}`);
  }
}

export async function createTemplate(
  workspaceId: string,
  userId: string | null,
  input: { name: string; channel: Channel; subject?: string | null; body: string; viewId?: string | null; formId?: string | null },
): Promise<MessageTemplate> {
  const viewId = input.viewId ?? null;
  const formId = input.formId ?? null;
  await checkForm(viewId, formId);
  const subject = input.channel === "email" ? (input.subject ?? null) : null;
  const body = cleanBody(input.channel, input.body);
  await checkName(workspaceId, viewId, input.name);
  await checkPlaceholders(viewId, subject, body);
  const [{ id }] = await db()
    .insert(emailTemplates)
    .values({ workspaceId, viewId, formId, name: input.name, channel: input.channel, subject, body, createdBy: userId })
    .$returningId();
  return getTemplate(workspaceId, id);
}

export async function updateTemplate(
  workspaceId: string,
  id: string,
  input: { name?: string; subject?: string | null; body?: string; formId?: string | null },
): Promise<MessageTemplate> {
  const current = await getTemplate(workspaceId, id);
  const next = {
    name: input.name ?? current.name,
    subject: input.subject !== undefined ? input.subject : current.subject,
    body: input.body !== undefined ? cleanBody(current.channel, input.body) : current.body,
    formId: input.formId !== undefined ? input.formId : current.formId,
  };
  if (input.formId !== undefined) await checkForm(current.viewId, input.formId);
  if (current.channel === "email" && !next.subject?.trim()) throw badRequest("Email subject is required");
  if (current.channel !== "email") next.subject = null;
  if (input.name) await checkName(workspaceId, current.viewId, input.name, id);
  await checkPlaceholders(current.viewId, next.subject, next.body);
  await db().update(emailTemplates).set(next).where(eq(emailTemplates.id, id));
  return getTemplate(workspaceId, id);
}

export async function deleteTemplate(workspaceId: string, id: string) {
  const [res] = await db().delete(emailTemplates).where(and(eq(emailTemplates.id, id), eq(emailTemplates.workspaceId, workspaceId)));
  if (!res.affectedRows) throw notFound("Template not found");
}
