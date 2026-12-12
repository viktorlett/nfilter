import "server-only";
import { and, asc, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { actionMessages, actionRuns, databases, emailTemplates, views } from "@/db/schema";
import { db } from "../db";
import { badRequest, conflict } from "../errors";
import { enqueue, type Job } from "../jobs";
import { getColumns, getView, iterateRecords, queryRecords } from "../repo";
import { formLinkValues, formPlaceholders, formsForRun } from "../forms";
import { htmlToText, isBlank, isHtml, renderHtmlTemplate, sanitizeEmailHtml } from "../rich-text";
import { renderTemplate, unknownPlaceholders } from "../template";
import { getTemplate } from "../templates";
import type { ActionConfig, ActionMessage, ActionRun, Channel, RunStatus, View } from "../types";
import { RECIPIENT_TYPES } from "../types";
import { formatValue } from "../values";
import { columnsForView } from "../view-columns";
import { getProvider } from "./registry";

/** Most rows one run will message. */
export const MAX_RECIPIENTS = 100_000;
/** Runs up to this many rows are sent inside the request; bigger ones go to the background worker. */
export const INLINE_LIMIT = 500;

/** ACTIONS_INLINE_LIMIT overrides INLINE_LIMIT; 0 sends every run through the background worker. */
export function inlineLimit(value = process.env.ACTIONS_INLINE_LIMIT): number {
  const n = Number(value?.trim() || NaN);
  return Number.isInteger(n) && n >= 0 ? n : INLINE_LIMIT;
}

const CHANNEL_NAMES: Record<Channel, string> = { email: "Email", sms: "SMS", whatsapp: "WhatsApp" };

/** The run's name: what the user typed, else the template's name, else "Email to <view>". */
export function actionName(input: { name?: string | null; channel: Channel }, templateName: string | null, viewName: string): string {
  const name = input.name?.trim() || templateName || `${CHANNEL_NAMES[input.channel]} to ${viewName}`;
  return name.slice(0, 191);
}

export type ActionInput = ActionConfig & { name?: string; templateId?: string | null };
type Actor = { workspaceId: string; userId: string | null };

/**
 * Checks an action against its view. Saving (`send: false`) needs only a valid recipient column and template;
 * sending also needs the email subject and known placeholders, and snapshots the view's forms.
 */
async function resolveAction(viewId: string, input: ActionInput, actor: Actor, send: boolean) {
  const { name: rawName, templateId = null, channel, recipientKey, subject, body, dedupe } = input;
  // A rich-text email body is kept sanitized; SMS and WhatsApp stay plain text.
  const cleanBody = channel === "email" && isHtml(body) ? sanitizeEmailHtml(body) : body;
  if (isBlank(cleanBody)) throw badRequest("Message is required");
  let config: ActionConfig = { channel, recipientKey, ...(subject !== undefined ? { subject } : {}), body: cleanBody, dedupe };
  const view = await getView(viewId);
  // The template must be the workspace's, usable on this view and for this channel.
  const template = templateId ? await getTemplate(actor.workspaceId, templateId) : null;
  if (template && template.viewId !== null && template.viewId !== viewId) throw badRequest("That template belongs to another view");
  if (template && template.channel !== channel) throw badRequest(`That template is for ${CHANNEL_NAMES[template.channel]}, not ${CHANNEL_NAMES[channel]}`);
  const name = actionName({ name: rawName, channel }, template?.name ?? null, view.name);
  // The view's own columns can be the recipient and be used in placeholders, like database columns.
  const columns = columnsForView(await getColumns(view.databaseId), view);
  const recipientCol = columns.find((c) => c.key === recipientKey);
  if (!recipientCol) throw badRequest("Recipient column not found");
  if (!RECIPIENT_TYPES[channel].includes(recipientCol.type)) {
    throw badRequest(`"${recipientCol.name}" is a ${recipientCol.type} column and can't receive ${channel}`);
  }
  if (send) {
    if (channel === "email" && !subject?.trim()) throw badRequest("Email subject is required");
    // Columns of the database and the view, plus {{form_link}} / {{form_link:<key>}} for the view's forms.
    const known = [...columns.map((c) => c.key), ...formPlaceholders(view.forms)];
    const unknown = unknownPlaceholders(known, cleanBody, subject);
    if (unknown.length) throw badRequest(`Unknown placeholder(s): ${unknown.map((k) => `{{${k}}}`).join(", ")}`);
    // Snapshot the forms, so form links don't change if a form is edited during or after the send.
    config = { ...config, forms: formsForRun(view.forms, template?.formId ?? null) };
  }
  return { view, config, name, templateId };
}

function providerFor(channel: Channel) {
  try {
    return getProvider(channel);
  } catch (e) {
    throw badRequest((e as Error).message);
  }
}

/** Sends a started run: small ones before this returns, large ones through the background worker. */
async function launch(runId: string, view: View) {
  const { total, totalCapped } = await queryRecords(view.databaseId, { filter: view.filter, sorts: view.sorts, pageSize: 1, viewId: view.id, limit: view.rowLimit });
  const limit = inlineLimit();
  if (limit > 0 && total !== null && total <= limit && !totalCapped) {
    await runActionJob(runId);
  } else {
    await enqueue("action.run", { runId }, { maxAttempts: 3 });
  }
  return getRun(runId);
}

/**
 * Starts a messaging action for every row of a saved view. Small runs finish before this returns;
 * large ones are queued and report progress through the run's counters.
 */
export async function startViewAction(viewId: string, input: ActionInput, actor: Actor): Promise<ActionRun> {
  const { view, config, name, templateId } = await resolveAction(viewId, input, actor, true);
  const provider = providerFor(config.channel);
  const [{ id: runId }] = await db()
    .insert(actionRuns)
    .values({
      viewId,
      databaseId: view.databaseId,
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      name,
      templateId,
      channel: config.channel,
      provider: provider.name,
      config,
      filter: view.filter,
      sorts: view.sorts,
      rowLimit: view.rowLimit,
      scope: view.parentScope,
    })
    .$returningId();
  return launch(runId, view);
}

/**
 * Saves an action to send later (Save). Nothing is sent and no rows are picked: the view's rows, filter and
 * forms are read when it is sent.
 */
export async function saveDraft(viewId: string, input: ActionInput, actor: Actor): Promise<ActionRun> {
  if (!input.name?.trim()) throw badRequest("Give the action a name");
  const { view, config, name, templateId } = await resolveAction(viewId, input, actor, false);
  const [{ id }] = await db()
    .insert(actionRuns)
    .values({
      viewId,
      databaseId: view.databaseId,
      workspaceId: actor.workspaceId,
      userId: actor.userId,
      name,
      templateId,
      status: "draft",
      channel: config.channel,
      provider: "",
      config,
    })
    .$returningId();
  return getRun(id);
}

async function getDraft(runId: string) {
  const run = await getRun(runId);
  if (run.status !== "draft") throw conflict("This action was already sent");
  if (!run.viewId) throw badRequest("The view of this action was deleted");
  return run as ActionRun & { viewId: string };
}

/** Changes a saved action that hasn't been sent. */
export async function updateDraft(runId: string, input: ActionInput, actor: Actor): Promise<ActionRun> {
  const run = await getDraft(runId);
  if (!input.name?.trim()) throw badRequest("Give the action a name");
  if (input.channel !== run.channel) throw badRequest("A saved action keeps its channel");
  const { config, name, templateId } = await resolveAction(run.viewId, input, actor, false);
  const [res] = await db()
    .update(actionRuns)
    .set({ config, name, templateId })
    .where(and(eq(actionRuns.id, runId), eq(actionRuns.status, "draft")));
  if (!res.affectedRows) throw conflict("This action was already sent");
  return getRun(runId);
}

/**
 * Sends a saved action to the rows its view matches now. Only one request can turn the draft into a run:
 * the change is made only while the status is still "draft", so a second click or request gets 409.
 */
export async function sendDraft(runId: string, actor: Actor): Promise<ActionRun> {
  const run = await getDraft(runId);
  const { view, config, name } = await resolveAction(run.viewId, { ...run.config, name: run.name, templateId: run.templateId }, actor, true);
  const provider = providerFor(config.channel);
  const [res] = await db()
    .update(actionRuns)
    .set({
      status: "queued",
      name,
      config,
      provider: provider.name,
      filter: view.filter,
      sorts: view.sorts,
      rowLimit: view.rowLimit,
      scope: view.parentScope,
      userId: actor.userId,
      createdAt: sql`CURRENT_TIMESTAMP`,
    })
    .where(and(eq(actionRuns.id, runId), eq(actionRuns.status, "draft")));
  if (!res.affectedRows) throw conflict("This action was already sent");
  return launch(runId, view);
}

/** Deletes a saved action. Sent actions stay in the outbox. */
export async function deleteDraft(runId: string) {
  const [res] = await db().delete(actionRuns).where(and(eq(actionRuns.id, runId), eq(actionRuns.status, "draft")));
  if (!res.affectedRows) throw conflict("Only saved actions that haven't been sent can be deleted");
}

/** Job handler: sends the run's messages. Safe to run again after a crash: finished rows are skipped. */
export async function runActionJob(runId: string, job?: Pick<Job, "attempts" | "maxAttempts">) {
  const run = await getRun(runId);
  // Drafts are sent only through sendDraft, which makes them "queued" first.
  if (run.status === "completed" || run.status === "draft") return;
  const { config } = run;
  try {
    const provider = getProvider(config.channel);
    // With its view still there, the view's own columns are read too (recipient, placeholders, filter).
    const view = run.viewId ? await getView(run.viewId).catch(() => null) : null;
    const viewId = view?.id ?? null;
    const columns = columnsForView(await getColumns(run.databaseId), view);
    const recipientCol = columns.find((c) => c.key === config.recipientKey);
    await db().update(actionRuns).set({ status: "running" }).where(eq(actionRuns.id, runId));
    const [snapshot] = await db()
      .select({ filter: actionRuns.filter, sorts: actionRuns.sorts, rowLimit: actionRuns.rowLimit, scope: actionRuns.scope })
      .from(actionRuns)
      .where(eq(actionRuns.id, runId));

    // Resume state: what a previous attempt already did.
    const prior = await db()
      .select({ recipient: actionMessages.recipient, status: actionMessages.status })
      .from(actionMessages)
      .where(eq(actionMessages.runId, runId));
    const counts = { total: prior.length, sent: 0, failed: 0, skipped: 0 };
    const seen = new Set<string>();
    for (const m of prior) {
      counts[m.status]++;
      if (m.recipient) seen.add(m.recipient.toLowerCase());
    }

    // The rows as they were picked when the send started: filter, sorts, row limit and parent scope.
    const rows = iterateRecords(run.databaseId, snapshot?.filter ?? undefined, snapshot?.sorts ?? undefined, {
      viewId,
      limit: snapshot?.rowLimit ?? null,
      scopes: snapshot?.scope ? [snapshot.scope] : [],
    });
    outer: for await (const batch of rows) {
      const done = new Set(
        (
          await db()
            .select({ recordId: actionMessages.recordId })
            .from(actionMessages)
            .where(and(eq(actionMessages.runId, runId), inArray(actionMessages.recordId, batch.map((r) => r.id))))
        ).map((r) => r.recordId),
      );
      const rows: (typeof actionMessages.$inferInsert)[] = [];
      for (const record of batch) {
        if (done.has(record.id)) continue;
        if (counts.total >= MAX_RECIPIENTS) break outer;
        counts.total++;
        const to = formatValue(record.data[config.recipientKey]).trim();
        const values = { ...record.data, ...formLinkValues(config.forms ?? [], record.data) };
        const subject = config.channel === "email" ? renderTemplate(config.subject ?? "", values) : null;
        // Email bodies from the rich-text editor are filled as HTML (values escaped); the outbox keeps the HTML.
        const html = config.channel === "email" && isHtml(config.body) ? renderHtmlTemplate(config.body, values) : null;
        const body = html ?? renderTemplate(config.body, values);
        let status: ActionMessage["status"];
        let error: string | null = null;
        let messageId: string | null = null;
        if (!to) {
          status = "skipped";
          error = `No ${recipientCol?.name ?? "recipient"}`;
        } else if (config.dedupe && seen.has(to.toLowerCase())) {
          status = "skipped";
          error = "Duplicate recipient";
        } else {
          seen.add(to.toLowerCase());
          try {
            const result = await provider.send({
              channel: config.channel,
              to,
              subject: subject ?? undefined,
              body: html ? htmlToText(html) : body,
              ...(html ? { html } : {}),
            });
            if (result.ok) {
              status = "sent";
              messageId = result.providerMessageId ?? null;
            } else {
              status = "failed";
              error = result.error;
            }
          } catch (e) {
            status = "failed";
            error = (e as Error).message;
          }
        }
        counts[status]++;
        rows.push({
          runId,
          recordId: record.id,
          recipient: to || null,
          subject,
          body,
          status,
          providerMessageId: messageId,
          error: error?.slice(0, 1000) ?? null,
        });
      }
      if (rows.length) await db().insert(actionMessages).values(rows);
      await db().update(actionRuns).set(counts).where(eq(actionRuns.id, runId)); // progress for the UI
    }
    await finishRun(runId, "completed", counts);
  } catch (e) {
    // With retries left the job queue runs this again and resumes; otherwise the run is over.
    if (!job || job.attempts >= job.maxAttempts) await db().update(actionRuns).set({ status: "failed", finishedAt: sql`CURRENT_TIMESTAMP` }).where(eq(actionRuns.id, runId));
    throw e;
  }
}

function finishRun(runId: string, status: "completed" | "failed", counts: Pick<ActionRun, "total" | "sent" | "failed" | "skipped">) {
  return db()
    .update(actionRuns)
    .set({ status, ...counts, finishedAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(actionRuns.id, runId));
}

const runSelect = () =>
  db()
    .select({ run: actionRuns, viewName: views.name, databaseName: databases.name, templateName: emailTemplates.name })
    .from(actionRuns)
    .innerJoin(databases, eq(databases.id, actionRuns.databaseId))
    .leftJoin(views, eq(views.id, actionRuns.viewId))
    .leftJoin(emailTemplates, eq(emailTemplates.id, actionRuns.templateId));

function toRun(r: { run: typeof actionRuns.$inferSelect; viewName: string | null; databaseName: string; templateName: string | null }): ActionRun {
  // The start-of-run filter/sorts snapshot is internal and not part of the API.
  const { filter: _snapshotFilter, sorts: _snapshotSorts, ...run } = r.run;
  return { ...run, viewName: r.viewName, databaseName: r.databaseName, templateName: r.templateName };
}

export async function getRun(runId: string): Promise<ActionRun> {
  const [row] = await runSelect().where(eq(actionRuns.id, runId));
  if (!row) throw badRequest("Run not found");
  return toRun(row);
}

/** Runs of the workspace, newest first. Saved (draft) actions are listed only with `status: "draft"`. */
export async function listRuns(filter: { workspaceId: string; viewId?: string; databaseId?: string; status?: RunStatus }): Promise<ActionRun[]> {
  const conditions: SQL[] = [eq(actionRuns.workspaceId, filter.workspaceId)];
  conditions.push(filter.status ? eq(actionRuns.status, filter.status) : ne(actionRuns.status, "draft"));
  if (filter.viewId) conditions.push(eq(actionRuns.viewId, filter.viewId));
  if (filter.databaseId) conditions.push(eq(actionRuns.databaseId, filter.databaseId));
  const rows = await runSelect()
    .where(and(...conditions))
    .orderBy(desc(actionRuns.id))
    .limit(200);
  return rows.map(toRun);
}

export async function listRunMessages(runId: string, page = 1, pageSize = 100): Promise<ActionMessage[]> {
  return db()
    .select({
      id: actionMessages.id,
      recordId: actionMessages.recordId,
      recipient: actionMessages.recipient,
      subject: actionMessages.subject,
      body: actionMessages.body,
      status: actionMessages.status,
      providerMessageId: actionMessages.providerMessageId,
      error: actionMessages.error,
    })
    .from(actionMessages)
    .where(eq(actionMessages.runId, runId))
    .orderBy(asc(actionMessages.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
}
