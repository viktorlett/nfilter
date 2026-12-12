@AGENTS.md

# nfilter

## Tests are required for every change

Every new or changed method, route handler or API behaviour must come with tests in the same change:
unit tests in `tests/unit/` for `src/lib/` code, API tests in `tests/api/` for `src/app/api/` routes.
Bug fixes start with a failing test. Follow `docs/testing.md` (also available as the `write-tests` skill).

Done means `npm test`, `npm run typecheck` and `npm run lint` all pass.

## Notes

- Database access uses Drizzle ORM (`src/db/schema.ts`, `src/lib/db.ts`). Schema changes need `npm run db:generate` and the new file in `drizzle/`.
- Only `nf_databases`, `nf_columns`, `nf_views`, `nf_view_columns`, `nf_view_cell_values`, `nf_view_forms` and `nf_email_templates` carry the `nf_` prefix (`DATABASES`/`COLUMNS`/`VIEWS` are MySQL keywords and `information_schema` names); every other table has a plain name (`users`, `records`, …). Raw SQL must use these names; `tests/unit/table-names.test.ts` checks it.
- View columns (`nf_view_columns`, values in `nf_view_cell_values`) belong to one view. They reach filters/grid as `Column` with `viewId` set (`src/lib/view-columns.ts`); their keys never collide with database column keys. Import/template use database columns only.
- Ids are UUIDv7 strings, `BINARY(16)` in MySQL (`uuid()` custom type in `src/db/schema.ts`, made by `uuidv7()` in `src/lib/uuid.ts`). Drizzle `eq`/`inArray`/insert convert them; inside raw `sql` use `uuidSql(id)` (`src/lib/uuid-sql.ts`). Route ids go through `idParam()`, body ids through `idSchema`: non-UUIDs are 400. Never `Number()` an id.
- Rows are JSON in `records.data`, keyed by column key; filters compile to Drizzle `sql` over JSON in `src/lib/filters.ts`.
- Inside `db().select({...})` Drizzle renders columns unqualified, so correlated subqueries must qualify columns by hand (see `listDatabases`).
- Multi-tenant: data routes use `handler((req, params, auth) => ...)` and must check ids with `src/lib/access.ts` (`assertDatabase`/`assertView`/`assertRun`) before calling `src/lib/repo.ts`; lists take `auth.workspaceId`. Add every new data route to `tests/api/tenancy.test.ts`.
- Forms (`src/lib/forms.ts` pure, `src/lib/view-forms.ts` server) write answers only to view columns. `POST /api/forms/:token/responses` is the one public data route: token only, hashed in `nf_view_forms.token_hash`.
- Messaging goes through `src/lib/actions/registry.ts`; only the mock provider exists. Ask before adding a paid provider.
