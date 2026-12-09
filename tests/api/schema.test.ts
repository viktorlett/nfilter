import { getTableConfig } from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ALL_TABLES } from "@/db/schema";
import { db } from "@/lib/db";

// The test database is built from the SQL migrations in drizzle/. If src/db/schema.ts changes without
// `npm run db:generate`, the migrated tables no longer match and this test fails.
describe("Drizzle schema vs migrations", () => {
  for (const table of ALL_TABLES) {
    const config = getTableConfig(table);
    it(`${config.name} has exactly the columns defined in src/db/schema.ts`, async () => {
      const [rows] = (await db().execute(sql`
        SELECT column_name AS name, is_nullable AS nullable
        FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = ${config.name}
        ORDER BY column_name`)) as unknown as [{ name: string; nullable: "YES" | "NO" }[]];
      const actual = rows.map((r) => `${r.name}:${r.nullable === "NO" ? "not null" : "null"}`);
      const expected = config.columns
        .map((c) => `${c.name}:${c.notNull ? "not null" : "null"}`)
        .sort((a, b) => a.localeCompare(b));
      expect(actual.sort((a, b) => a.localeCompare(b))).toEqual(expected);
    });
  }

  it("migrations create exactly the tables in src/db/schema.ts, with nf_ only on the database, column, view and template tables", async () => {
    const [rows] = (await db().execute(sql`
      SELECT table_name AS name FROM information_schema.tables
      WHERE table_schema = DATABASE() AND table_name <> '__drizzle_migrations'`)) as unknown as [{ name: string }[]];
    const actual = rows.map((r) => r.name).sort();
    expect(actual).toEqual(ALL_TABLES.map((t) => getTableConfig(t).name).sort());
    expect(actual.filter((n) => n.startsWith("nf_"))).toEqual(["nf_columns", "nf_databases", "nf_email_templates", "nf_view_cell_values", "nf_view_columns", "nf_view_forms", "nf_views"]);
  });

  it("foreign keys carry the names Drizzle derives from the current table names", async () => {
    const [rows] = (await db().execute(sql`
      SELECT constraint_name AS name FROM information_schema.table_constraints
      WHERE table_schema = DATABASE() AND constraint_type = 'FOREIGN KEY'`)) as unknown as [{ name: string }[]];
    const expected = ALL_TABLES.flatMap((t) => getTableConfig(t).foreignKeys.map((fk) => fk.getName())).sort();
    expect(rows.map((r) => r.name).sort()).toEqual(expected);
  });
});
