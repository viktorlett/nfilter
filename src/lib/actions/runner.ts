import "server-only";
import { exec, query } from "../db";
import { badRequest } from "../errors";
import { getColumns, getView, iterateRecords } from "../repo";
import { renderTemplate, templateKeys } from "../template";
import type { ActionConfig, ActionMessage, ActionRun } from "../types";
import { RECIPIENT_TYPES } from "../types";
import { formatValue } from "../values";
import { getProvider } from "./registry";

const MAX_RECIPIENTS = 10_000;

/** Runs a messaging action for every row of a saved view and records each outcome. */
export async function runViewAction(viewId: number, config: ActionConfig): Promise<ActionRun> {
  const view = await getView(viewId);
  const columns = await getColumns(view.databaseId);
  const recipientCol = columns.find((c) => c.key === config.recipientKey);
  if (!recipientCol) throw badRequest("Recipient column not found");
  if (!RECIPIENT_TYPES[config.channel].includes(recipientCol.type)) {
    throw badRequest(`"${recipientCol.name}" is a ${recipientCol.type} column and can't receive ${config.channel}`);
  }
  if (config.channel === "email" && !config.subject?.trim()) throw badRequest("Email subject is required");
  const keys = new Set(columns.map((c) => c.key));
  const unknown = [...templateKeys(config.body), ...templateKeys(config.subject ?? "")].filter((k) => !keys.has(k));
  if (unknown.length) throw badRequest(`Unknown placeholder(s): ${[...new Set(unknown)].map((k) => `{{${k}}}`).join(", ")}`);

  let provider;
  try {
    provider = getProvider(config.channel);
  } catch (e) {
    throw badRequest((e as Error).message);
  }

  const res = await exec(
    "INSERT INTO nf_action_runs (view_id, database_id, channel, provider, config) VALUES (?, ?, ?, ?, ?)",
    [viewId, view.databaseId, config.channel, provider.name, JSON.stringify(config)],
  );
  const runId = res.insertId;
  const counts = { total: 0, sent: 0, failed: 0, skipped: 0 };
  const seen = new Set<string>();

  try {
    outer: for await (const batch of iterateRecords(view.databaseId, view.filter, view.sorts)) {
      const rows: unknown[][] = [];
      for (const record of batch) {
        if (counts.total >= MAX_RECIPIENTS) break outer;
        counts.total++;
        const to = formatValue(record.data[config.recipientKey]).trim();
        const subject = config.channel === "email" ? renderTemplate(config.subject ?? "", record.data) : null;
        const body = renderTemplate(config.body, record.data);
        let status: ActionMessage["status"];
        let error: string | null = null;
        let messageId: string | null = null;
        if (!to) {
          status = "skipped";
          error = `No ${recipientCol.name}`;
        } else if (config.dedupe && seen.has(to.toLowerCase())) {
          status = "skipped";
          error = "Duplicate recipient";
        } else {
          seen.add(to.toLowerCase());
          try {
            const result = await provider.send({ channel: config.channel, to, subject: subject ?? undefined, body });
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
        rows.push([runId, record.id, to || null, subject, body, status, messageId, error?.slice(0, 1000) ?? null]);
      }
      if (rows.length) {
        await exec(
          "INSERT INTO nf_action_messages (run_id, record_id, recipient, subject, body, status, provider_message_id, error) VALUES ?",
          [rows],
        );
      }
    }
    await exec(
      "UPDATE nf_action_runs SET status = 'completed', total = ?, sent = ?, failed = ?, skipped = ?, finished_at = CURRENT_TIMESTAMP WHERE id = ?",
      [counts.total, counts.sent, counts.failed, counts.skipped, runId],
    );
  } catch (e) {
    await exec(
      "UPDATE nf_action_runs SET status = 'failed', total = ?, sent = ?, failed = ?, skipped = ?, finished_at = CURRENT_TIMESTAMP WHERE id = ?",
      [counts.total, counts.sent, counts.failed, counts.skipped, runId],
    );
    throw e;
  }
  return getRun(runId);
}

const RUN_SELECT = `SELECT r.*, v.name AS view_name, d.name AS database_name
  FROM nf_action_runs r JOIN nf_databases d ON d.id = r.database_id LEFT JOIN nf_views v ON v.id = r.view_id`;

function toRun(r: Record<string, unknown>): ActionRun {
  return {
    id: r.id as number,
    viewId: (r.view_id as number) ?? null,
    viewName: (r.view_name as string) ?? null,
    databaseId: r.database_id as number,
    databaseName: r.database_name as string,
    channel: r.channel as ActionRun["channel"],
    provider: r.provider as string,
    status: r.status as ActionRun["status"],
    config: (typeof r.config === "string" ? JSON.parse(r.config) : r.config) as ActionConfig,
    total: r.total as number,
    sent: r.sent as number,
    failed: r.failed as number,
    skipped: r.skipped as number,
    createdAt: r.created_at as string,
    finishedAt: (r.finished_at as string) ?? null,
  };
}

export async function getRun(runId: number): Promise<ActionRun> {
  const [row] = await query(`${RUN_SELECT} WHERE r.id = ?`, [runId]);
  if (!row) throw badRequest("Run not found");
  return toRun(row);
}

export async function listRuns(filter: { viewId?: number; databaseId?: number } = {}): Promise<ActionRun[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.viewId) {
    where.push("r.view_id = ?");
    params.push(filter.viewId);
  }
  if (filter.databaseId) {
    where.push("r.database_id = ?");
    params.push(filter.databaseId);
  }
  const rows = await query(
    `${RUN_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY r.id DESC LIMIT 200`,
    params,
  );
  return rows.map(toRun);
}

export async function listRunMessages(runId: number, page = 1, pageSize = 100): Promise<ActionMessage[]> {
  const rows = await query(
    "SELECT * FROM nf_action_messages WHERE run_id = ? ORDER BY id LIMIT ? OFFSET ?",
    [runId, pageSize, (page - 1) * pageSize],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    recordId: r.record_id === null ? null : Number(r.record_id),
    recipient: r.recipient,
    subject: r.subject,
    body: r.body,
    status: r.status,
    providerMessageId: r.provider_message_id,
    error: r.error,
  }));
}
