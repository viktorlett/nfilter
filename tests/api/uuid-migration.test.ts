// drizzle/0012_uuid_primary_keys.sql turns integer ids into UUIDv7 BINARY(16) ids and must keep every row and
// every link between rows. This builds a separate database at migration 0011, fills it with rows of every table
// (with gaps in the ids, ids inside JSON and a few dangling references), runs 0012 and checks the result, and that
// the migrated schema is exactly the one a fresh database gets.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import mysql from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = path.resolve(__dirname, "../../drizzle");
const LAST_INTEGER_ID_MIGRATION = 11; // 0011_view_row_limit
const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const testUrl = new URL(process.env.DATABASE_URL!);
const testDb = decodeURIComponent(testUrl.pathname.slice(1));
const migDb = `${testDb.replace(/_test$/, "")}_uuid_migration_test`;
const migUrl = new URL(testUrl.href);
migUrl.pathname = `/${migDb}`;

let conn: mysql.Connection;
let tmp: string;

async function rows<T = Record<string, unknown>>(q: string, params: unknown[] = []): Promise<T[]> {
  const [r] = await conn.query(q, params);
  return r as T[];
}

/** The drizzle folder with the journal cut after `last`, to build a database as it was before 0012. */
function migrationsUpTo(last: number): string {
  const dir = path.join(tmp, `upto-${last}`);
  cpSync(MIGRATIONS, dir, { recursive: true });
  const journalPath = path.join(dir, "meta/_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= last);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

const T0 = "2026-03-01 08:00:00";
const T1 = "2026-03-01 08:00:01";
const T2 = "2026-03-02 09:30:00";

/** Rows of every table as they are at 0011: integer ids with gaps, some created in the same second. */
async function seedLegacy() {
  const q = (s: string, p: unknown[] = []) => conn.query(s, p);
  await q(`INSERT INTO users (id, email, name, password_hash, created_at) VALUES (1, 'alice@example.com', 'Alice', 'x', ?), (7, 'bob@example.com', 'Bob', 'x', ?)`, [T0, T1]);
  await q(`INSERT INTO workspaces (id, name, created_at) VALUES (1, 'Alpha', ?), (3, 'Beta', ?)`, [T0, T1]);
  await q(`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (1, 1, 'owner'), (3, 7, 'owner'), (1, 7, 'member')`);
  await q(`INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at) VALUES ('tok-a', 1, 1, '2030-01-01'), ('tok-b', 7, NULL, '2030-01-01')`);
  await q(`INSERT INTO nf_databases (id, workspace_id, name, created_at) VALUES (5, 1, 'CRM', ?), (9, 3, 'Other', ?)`, [T0, T1]);
  await q(`INSERT INTO nf_columns (id, database_id, name, \`key\`, type, options, position, index_status, created_at) VALUES
    (10, 5, 'Name', 'name', 'text', NULL, 0, 'ready', ?), (11, 5, 'Plan', 'plan', 'select', '["Pro","Free"]', 1, 'none', ?),
    (14, 9, 'X', 'x', 'text', NULL, 0, 'building', ?)`, [T0, T0, T1]);
  // Ids out of step with time inside one second (100..105) and across seconds; the old order is by id.
  await q(`INSERT INTO records (id, database_id, data, created_at) VALUES
    (100, 5, '{"name": "An", "plan": "Pro"}', ?), (101, 5, '{"name": "Binh", "plan": "Free"}', ?), (105, 5, '{"name": "Chi"}', ?),
    (300, 5, '{"name": "Dung"}', ?), (301, 5, '{"name": "Giang"}', ?), (400, 9, '{"x": "y"}', ?)`, [T0, T0, T0, T2, T2, T2]);
  await q(`INSERT INTO record_index (record_id, column_id, num, str, trunc) VALUES (100, 10, NULL, 'an', 0), (101, 10, NULL, 'binh', 0)`);
  const filter = JSON.stringify({ type: "group", conjunction: "and", children: [] });
  await q(`INSERT INTO nf_views (id, database_id, name, filter, sorts, parent_view_id, parent_filter, row_limit, parent_scope, created_at) VALUES
    (20, 5, 'Base', ?, '[]', NULL, NULL, 3, NULL, ?), (21, 5, 'Step', ?, '[]', 20, ?, NULL, ?, ?)`,
    [filter, T0, filter, filter, JSON.stringify({ filter: JSON.parse(filter), sorts: [], limit: 3 }), T1]);
  await q(`INSERT INTO nf_view_columns (id, view_id, name, \`key\`, type, position, created_at) VALUES (30, 21, 'Stage', 'stage', 'text', 0, ?)`, [T1]);
  await q(`INSERT INTO nf_view_cell_values (column_id, record_id, value) VALUES (30, 100, '"Won"'), (30, 105, '"Lost"')`);
  await q(`INSERT INTO nf_view_forms (id, view_id, name, \`key\`, provider, form_url, identifier_key, prefill, token_hash, created_at)
    VALUES (40, 21, 'Feedback', 'feedback', 'other', 'https://tally.so/r/x', 'name', '{}', 'hash-1', ?)`, [T1]);
  await q(`INSERT INTO nf_email_templates (id, workspace_id, view_id, form_id, name, channel, subject, body, created_by, created_at) VALUES
    (50, 1, 21, 40, 'Step mail', 'email', 'Hi', 'Hello {{name}}', 1, ?), (51, 1, NULL, NULL, 'Everyone', 'sms', NULL, 'Hi', NULL, ?)`, [T1, T1]);
  await q(`INSERT INTO action_runs (id, view_id, database_id, workspace_id, user_id, name, template_id, channel, provider, status, config, created_at) VALUES
    (60, 21, 5, 1, 1, 'Mail step', 50, 'email', 'mock', 'completed', '{}', ?), (61, NULL, 5, 1, NULL, 'Queued', NULL, 'sms', 'mock', 'queued', '{}', ?)`, [T1, T2]);
  // 999 is a row deleted before the migration: action_messages.record_id has no foreign key.
  await q(`INSERT INTO action_messages (id, run_id, record_id, recipient, status, created_at) VALUES (70, 60, 100, 'an@x.test', 'sent', ?), (71, 60, 999, 'gone@x.test', 'sent', ?)`, [T1, T1]);
  await q(`INSERT INTO jobs (id, type, payload, status, created_at) VALUES
    (80, 'index.build', '{"columnId": 14}', 'queued', ?), (81, 'action.run', '{"runId": 61}', 'queued', ?),
    (82, 'action.run', '{"runId": 999}', 'queued', ?), (83, 'index.build', '{"columnId": 10}', 'completed', ?)`, [T2, T2, T2, T0]);
}

const COUNTS = ["users", "workspaces", "workspace_members", "sessions", "nf_databases", "nf_columns", "records", "nf_views", "nf_view_columns", "nf_view_cell_values", "nf_view_forms", "nf_email_templates", "action_runs", "action_messages"];
let before: Record<string, number>;

beforeAll(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), "nfilter-mig-"));
  const admin = await mysql.createConnection({ uri: testUrl.href });
  await admin.query(`DROP DATABASE IF EXISTS \`${migDb}\``);
  await admin.query(`CREATE DATABASE \`${migDb}\``);
  await admin.end();
  conn = await mysql.createConnection({ uri: migUrl.href, dateStrings: true });
  await migrate(drizzle(conn), { migrationsFolder: migrationsUpTo(LAST_INTEGER_ID_MIGRATION) });
  await seedLegacy();
  before = {};
  for (const t of COUNTS) before[t] = Number((await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n);
  await migrate(drizzle(conn), { migrationsFolder: MIGRATIONS });
}, 120_000);

afterAll(async () => {
  await conn?.query(`DROP DATABASE IF EXISTS \`${migDb}\``);
  await conn?.end();
  rmSync(tmp, { recursive: true, force: true });
});

describe("migration 0012: integer ids to UUIDv7", () => {
  it("keeps every row", async () => {
    for (const t of COUNTS) expect(Number((await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n), t).toBe(before[t]);
  });

  it("gives each row a v7 id that holds its created_at time", async () => {
    for (const t of ["users", "workspaces", "nf_databases", "nf_columns", "records", "nf_views", "nf_view_columns", "nf_view_forms", "nf_email_templates", "action_runs", "action_messages", "jobs"]) {
      const list = await rows<{ id: string; ms: number }>(`SELECT BIN_TO_UUID(id) AS id, UNIX_TIMESTAMP(created_at) * 1000 AS ms FROM ${t}`);
      for (const r of list) {
        expect(r.id, t).toMatch(V7);
        if (t !== "jobs") expect(parseInt(r.id.replace(/-/g, "").slice(0, 12), 16), t).toBe(Number(r.ms));
      }
    }
  });

  it("keeps rows in their old id order, also within one second", async () => {
    const names = await rows<{ name: string }>(`SELECT JSON_UNQUOTE(JSON_EXTRACT(data, '$.name')) AS name FROM records r JOIN nf_databases d ON d.id = r.database_id WHERE d.name = 'CRM' ORDER BY r.id`);
    expect(names.map((r) => r.name)).toEqual(["An", "Binh", "Chi", "Dung", "Giang"]);
  });

  it("keeps every link between rows", async () => {
    expect(await rows(`SELECT u.email, w.name, m.role FROM workspace_members m JOIN users u ON u.id = m.user_id JOIN workspaces w ON w.id = m.workspace_id ORDER BY u.email, w.name`)).toEqual([
      { email: "alice@example.com", name: "Alpha", role: "owner" },
      { email: "bob@example.com", name: "Alpha", role: "member" },
      { email: "bob@example.com", name: "Beta", role: "owner" },
    ]);
    expect(await rows(`SELECT s.token_hash AS t, u.email, w.name AS ws FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN workspaces w ON w.id = s.workspace_id ORDER BY t`)).toEqual([
      { t: "tok-a", email: "alice@example.com", ws: "Alpha" },
      { t: "tok-b", email: "bob@example.com", ws: null },
    ]);
    expect(await rows(`SELECT d.name, w.name AS ws, (SELECT COUNT(*) FROM records r WHERE r.database_id = d.id) AS n, (SELECT GROUP_CONCAT(c.\`key\` ORDER BY c.position) FROM nf_columns c WHERE c.database_id = d.id) AS cols FROM nf_databases d JOIN workspaces w ON w.id = d.workspace_id ORDER BY d.name`)).toEqual([
      { name: "CRM", ws: "Alpha", n: 5, cols: "name,plan" },
      { name: "Other", ws: "Beta", n: 1, cols: "x" },
    ]);
    expect(await rows(`SELECT v.name, p.name AS parent, d.name AS db, v.row_limit FROM nf_views v LEFT JOIN nf_views p ON p.id = v.parent_view_id JOIN nf_databases d ON d.id = v.database_id ORDER BY v.name`)).toEqual([
      { name: "Base", parent: null, db: "CRM", row_limit: 3 },
      { name: "Step", parent: "Base", db: "CRM", row_limit: null },
    ]);
    expect(await rows(`SELECT v.name AS view, c.\`key\`, JSON_UNQUOTE(JSON_EXTRACT(r.data, '$.name')) AS row_name, JSON_UNQUOTE(cv.value) AS value
      FROM nf_view_cell_values cv JOIN nf_view_columns c ON c.id = cv.column_id JOIN nf_views v ON v.id = c.view_id JOIN records r ON r.id = cv.record_id ORDER BY row_name`)).toEqual([
      { view: "Step", key: "stage", row_name: "An", value: "Won" },
      { view: "Step", key: "stage", row_name: "Chi", value: "Lost" },
    ]);
    expect(await rows(`SELECT f.name, v.name AS view FROM nf_view_forms f JOIN nf_views v ON v.id = f.view_id`)).toEqual([{ name: "Feedback", view: "Step" }]);
    expect(await rows(`SELECT t.name, w.name AS ws, v.name AS view, f.name AS form, u.email AS creator FROM nf_email_templates t JOIN workspaces w ON w.id = t.workspace_id
      LEFT JOIN nf_views v ON v.id = t.view_id LEFT JOIN nf_view_forms f ON f.id = t.form_id LEFT JOIN users u ON u.id = t.created_by ORDER BY t.name`)).toEqual([
      { name: "Everyone", ws: "Alpha", view: null, form: null, creator: null },
      { name: "Step mail", ws: "Alpha", view: "Step", form: "Feedback", creator: "alice@example.com" },
    ]);
    expect(await rows(`SELECT r.name, v.name AS view, d.name AS db, w.name AS ws, u.email AS user, t.name AS template FROM action_runs r JOIN nf_databases d ON d.id = r.database_id
      JOIN workspaces w ON w.id = r.workspace_id LEFT JOIN nf_views v ON v.id = r.view_id LEFT JOIN users u ON u.id = r.user_id LEFT JOIN nf_email_templates t ON t.id = r.template_id ORDER BY r.name`)).toEqual([
      { name: "Mail step", view: "Step", db: "CRM", ws: "Alpha", user: "alice@example.com", template: "Step mail" },
      { name: "Queued", view: null, db: "CRM", ws: "Alpha", user: null, template: null },
    ]);
    // The message of a row deleted before the migration keeps NULL: there is no row to point at.
    expect(await rows(`SELECT m.recipient, r.name AS run, JSON_UNQUOTE(JSON_EXTRACT(rec.data, '$.name')) AS row_name, m.record_id IS NULL AS no_row
      FROM action_messages m JOIN action_runs r ON r.id = m.run_id LEFT JOIN records rec ON rec.id = m.record_id ORDER BY m.recipient`)).toEqual([
      { recipient: "an@x.test", run: "Mail step", row_name: "An", no_row: 0 },
      { recipient: "gone@x.test", run: "Mail step", row_name: null, no_row: 1 },
    ]);
  });

  it("rewrites ids inside job payloads, fails queued jobs whose target is gone, and rebuilds the lookup index", async () => {
    expect(Number((await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM record_index`))[0].n)).toBe(0);
    expect(await rows(`SELECT name, index_status FROM nf_columns ORDER BY name`)).toEqual([
      { name: "Name", index_status: "building" },
      { name: "Plan", index_status: "none" },
      { name: "X", index_status: "building" },
    ]);
    const jobs = await rows<{ type: string; status: string; target: string | null; error: string | null; payload: Record<string, unknown> }>(`
      SELECT j.type, j.status, j.error, j.payload, COALESCE(c.name, r.name) AS target FROM jobs j
      LEFT JOIN nf_columns c ON j.type = 'index.build' AND BIN_TO_UUID(c.id) = JSON_UNQUOTE(JSON_EXTRACT(j.payload, '$.columnId'))
      LEFT JOIN action_runs r ON j.type = 'action.run' AND BIN_TO_UUID(r.id) = JSON_UNQUOTE(JSON_EXTRACT(j.payload, '$.runId'))
      ORDER BY j.type, CAST(j.status AS CHAR), target`);
    expect(jobs.map(({ type, status, target, error }) => ({ type, status, target, error }))).toEqual([
      { type: "action.run", status: "failed", target: null, error: "Its target was deleted before ids became UUIDs" },
      { type: "action.run", status: "queued", target: "Queued", error: null },
      { type: "index.build", status: "completed", target: "Name", error: null },
      // One rebuild per indexed column: X already had a queued build, so only Name gets a new one.
      { type: "index.build", status: "queued", target: "Name", error: null },
      { type: "index.build", status: "queued", target: "X", error: null },
    ]);
    for (const j of jobs.filter((x) => x.target)) expect(Object.values(j.payload)[0]).toMatch(V7);
  });

  it("leaves foreign keys working: deleting a database cascades to its rows, views and runs", async () => {
    await conn.query(`DELETE FROM nf_databases WHERE name = 'CRM'`);
    for (const t of ["records", "nf_views", "nf_view_cell_values", "action_runs", "action_messages"]) {
      const n = Number((await rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))[0].n);
      expect(n, t).toBe(t === "records" ? 1 : 0);
    }
    // ON DELETE SET NULL / CASCADE on the template's view.
    expect(await rows(`SELECT name FROM nf_email_templates`)).toEqual([{ name: "Everyone" }]);
  });

  it("ends with exactly the schema a fresh database gets from the migrations", async () => {
    const shape = async (db: string) => ({
      columns: await rows(
        `SELECT table_name AS t, column_name AS c, column_type AS type, is_nullable AS n, column_default AS d, extra AS x
         FROM information_schema.columns WHERE table_schema = ? AND table_name <> '__drizzle_migrations' ORDER BY t, c`,
        [db],
      ),
      indexes: await rows(
        `SELECT table_name AS t, index_name AS i, non_unique AS u, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS cols
         FROM information_schema.statistics WHERE table_schema = ? AND table_name <> '__drizzle_migrations' GROUP BY t, i, u ORDER BY t, i`,
        [db],
      ),
      foreignKeys: await rows(
        `SELECT k.table_name AS t, k.constraint_name AS name, k.column_name AS c, k.referenced_table_name AS ref, r.delete_rule AS del
         FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r
           ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name
         WHERE k.table_schema = ? ORDER BY t, name`,
        [db],
      ),
    });
    const migrated = await shape(migDb);
    const fresh = await shape(testDb);
    expect(migrated.columns).toEqual(fresh.columns);
    expect(migrated.indexes).toEqual(fresh.indexes);
    expect(migrated.foreignKeys).toEqual(fresh.foreignKeys);
    expect(migrated.columns.filter((c) => /_id$|^id$|created_by/.test(String(c.c)) && String(c.c) !== "provider_message_id").every((c) => c.type === "binary(16)")).toBe(true);
  });
});
