# nFilter

A Notion-style database tool: create databases with your own typed columns, import CSV files that must
follow the database definition, filter rows in a grid, and save filters as named **views**. A saved view is
a dataset you can act on: **send email, SMS, WhatsApp**, or **export CSV**.

Stack: Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · MySQL 8 · Drizzle ORM (`mysql2` driver) · Zod · Papa Parse.

## Getting started

Requirements: Node.js 20+ and MySQL 8.0+ (JSON functions are required).

```bash
npm install

# 1. Create a MySQL database and user (adjust names/passwords as you like)
mysql -u root -p -e "CREATE DATABASE nfilter; CREATE USER 'nfilter'@'localhost' IDENTIFIED BY 'nfilter'; GRANT ALL ON nfilter.* TO 'nfilter'@'localhost';"

# 2. Configure the connection
cp .env.example .env.local      # then edit DATABASE_URL if needed

# 3. Create the tables (applies the Drizzle migrations in drizzle/), and optionally load a sample
#    "Customers" database (200 rows, 2 views)
npm run db:migrate
npm run db:seed

# 4. Run
npm run dev                     # http://localhost:3000
```

On macOS with Homebrew: `brew install mysql && brew services start mysql`.

To run nFilter on a server (Linux cloud server or Windows VPS, with pm2, nginx/Caddy and HTTPS), follow
[docs/deploy.md](docs/deploy.md).

Open the app and create an account. The first account to sign up becomes the owner of any data that
existed before accounts were added (it was moved into "My workspace" by the migration).

## Tests

```bash
npm test            # unit + API tests
npm run test:unit   # pure functions, no database
npm run test:api    # every route handler against a real MySQL test database
```

API tests need a database whose name ends in `_test` (all its tables are dropped and recreated from the migrations on each run):

```bash
mysql -u root -p -e "CREATE DATABASE nfilter_test; GRANT ALL ON nfilter_test.* TO 'nfilter'@'localhost';"
# tests/api/uuid-migration.test.ts creates and drops a second database next to it to test migration 0012:
mysql -u root -p -e "GRANT ALL ON nfilter_uuid_migration_test.* TO 'nfilter'@'localhost';"
```

Override the connection with `TEST_DATABASE_URL` in `.env.local`. Every change must come with unit and API tests;
see `CLAUDE.md` and `docs/testing.md`.

## Database schema and migrations

The schema lives in `src/db/schema.ts` (Drizzle). Migrations are generated SQL files in `drizzle/`.

```bash
# after editing src/db/schema.ts
npm run db:generate -- --name add_something   # writes drizzle/000N_add_something.sql
npm run db:migrate                            # applies pending migrations
npm run db:studio                             # browse the data in Drizzle Studio
npm run db:backup -- ~/nfilter-backup.sql     # SQL dump of DATABASE_URL: mysqldump if installed, else a built-in dump
```

The core data tables carry the `nf_` prefix: `nf_databases`, `nf_columns`, `nf_views`, `nf_view_columns` and
`nf_view_cell_values` (`DATABASES`, `COLUMNS` and `VIEWS` are MySQL keywords and `information_schema` table names).
Everything else has a plain name (`users`, `workspaces`, `records`, `record_index`, `jobs`, `action_runs`, …).
Migrations `0004_drop_nf_prefix` and `0006_nf_view_tables` renamed tables in place with `RENAME TABLE`, so existing
data is kept. `tests/unit/table-names.test.ts` fails if source code uses an old name.

Commit the generated files in `drizzle/` with the schema change. The API tests build the test database from
these migrations and fail if they don't match `src/db/schema.ts`.

### Ids are UUIDv7

Every id (users, workspaces, databases, columns, rows, views, forms, templates, runs, messages, jobs) is a
[UUIDv7](https://www.rfc-editor.org/rfc/rfc9562#name-uuid-version-7) made by the app (`src/lib/uuid.ts`), stored as
`BINARY(16)` and shown everywhere else (API, URLs, job payloads) as the 36-character lowercase string. Ids can't
be guessed or counted, which backs up the workspace checks in `src/lib/access.ts` (those are still what stops
reading another workspace's data). Being time-ordered, new rows go to the end of each primary key like an
auto-increment id did, and rows still sort in the order they were added.

- `uuid()` in `src/db/schema.ts` is a Drizzle custom type: `eq`, `inArray`, inserts and selects take and return
  strings. Raw `sql` doesn't know a value is an id, so pass ids there through `uuidSql(id)` (`src/lib/uuid-sql.ts`).
- Route params go through `idParam()` (`src/lib/api.ts`) and body fields through `idSchema` (`src/lib/schemas.ts`):
  anything that isn't a UUID, old integer ids included, is a 400; a valid id that isn't in the workspace is a 404.

**Upgrading an existing database** (migration `0012_uuid_primary_keys`, hand-written): it keeps every row. Each
table gets a UUIDv7 built from the row's `created_at` and its old id (so rows keep their order), every foreign key
column is filled by joining its parent, ids inside job payloads become UUID strings (queued jobs whose target no
longer exists are marked failed), and the outbox keeps `record_id` NULL for rows deleted before. `record_index`
is derived data: it is emptied and every indexed column is rebuilt by a background job (filters read the JSON
until the rebuild is done). Old links like `/databases/12` stop working. To upgrade:

```bash
npm run db:backup -- ~/nfilter-before-uuid.sql   # the swap can't be undone without it
# stop the app and the worker, then
npm run db:migrate
```

Each table is rebuilt a few times, so allow a few minutes per million rows. Try it on a copy first.
`tests/api/uuid-migration.test.ts` runs it against a database full of old-style rows and checks every link.

User data in a row is not a SQL column: each row's values are a JSON document, so adding a column to a user's
database needs no migration. Filters on those values are built with Drizzle's `sql` template in `src/lib/filters.ts`.

## How it works

| Concept | What it is |
| --- | --- |
| **Database** | A named table you define. Each has any number of typed columns. |
| **Column** | `text`, `number`, `email`, `phone`, `date` (YYYY-MM-DD), `boolean` (checkbox) or `select` (fixed options). Columns can be required. Each gets a `key` (e.g. `full_name`) used in message templates. A database can start with no columns: add them later, or let its first CSV import make one `text` column per header. A column's type can be changed later (**Columns**, type menu; `PATCH /api/databases/:id/columns/:columnId` with `type`): every existing value is read again as the new type, values that don't fit refuse the change (422, `?dryRun=1` previews it) unless `invalidValues: "clear"` empties them, saved view filter conditions that no longer fit are removed, and an indexed column's index is rebuilt. New columns have no lookup index: turn one on per column in **Columns** (`PUT /api/databases/:id/columns/:columnId/index`, at most 20 per database) for faster filters and sorts on big databases. |
| **Row** | Stored as a JSON document in `records.data`, keyed by column key. Values are validated and normalized against the column type on every write (emails lowercased, phones stripped to `+digits`, select values matched to their option). |
| **Filter** | A tree of conditions joined by AND/OR, with nested groups. Operators depend on column type (contains, is, >, before, is any of, is empty, …). It compiles to a parameterized Drizzle `sql` condition over `JSON_EXTRACT`. |
| **View** | A saved filter + sort. A database has many views; they show as tabs above the grid. |
| **View column** | A column that exists in one view only (**+ Add column** at the end of the grid while a view is open), e.g. "Contacted?" or "Campaign note" for one audience. Same types as database columns, never required, at most 20 per view. Values are stored per view and row in `nf_view_cell_values`, so they never appear in the database, other views, imports or templates. A view's filter, sort, CSV export and actions (recipient and `{{placeholders}}`) can use them. Deleting the column, the view or the row deletes the values. |
| **Form** | A Google Form, Microsoft Form or other https form linked to a view (**Forms** next to Filter/Sort; one form per view, `MAX_VIEW_FORMS` in `src/lib/types.ts`). `{{form_link}}` (first form) or `{{form_link:<key>}}` in a message sends each row its link. Google Forms can be pre-filled per row: paste the form's "Get pre-filled link" link and map each `entry.<id>` to a column. Microsoft Forms can't be pre-filled by link, so everyone gets the same link. Answers come back into the **view's own columns**, matched to rows by an identifier column (usually Email): by CSV upload of the responses export, or one at a time through the form's webhook. |
| **Message template** | A saved subject + message for one channel, for the whole workspace or one view (`nf_email_templates`). Pick, save and update them in the Actions dialog; list, edit, duplicate and delete them on **Message templates**. View templates are checked against that view's placeholders; workspace ones when they are used. A view template can link the view's form: `{{form_link}}` then opens that form. |
| **Action** | **Save** keeps it to send later (status `draft`: nothing is sent and no rows are picked; Outbox → Saved lists them with Open, Send now, Duplicate, Delete); **Send** sends now. A saved action is sent to the rows its view matches at that moment, and can be sent only once. It has a name (shown in the Outbox; defaults to the template's name) and remembers the template it came from. Runs on a saved view: every row the view matches at that moment. Email / SMS / WhatsApp use message templates like `Hi {{full_name}}`; results land in the **Outbox**. |

### CSV import rules

* Headers are matched to columns automatically, in any order: by exact name, then key, then ignoring letter case,
  accents (Vietnamese included), spaces, hyphens, underscores and punctuation ("Full Name", "full_name", "FULL-NAME"
  and "fullname" all match), see `src/lib/header-match.ts`.
* Headers that match no column are ignored and listed (`ignored` in the response). A header that fits two columns,
  or two headers that fit one column, stop the import with a message instead of a guess.
* Required columns must be present (the error names the missing ones); optional columns may be left out.
* The response's `columns` says which header each column was read from. It is informational only.
* Every cell is checked against its column type. **Import** is all-or-nothing: if any line is invalid,
  nothing is imported and you get a list of problems by line and column. Blank lines are ignored.
* When only some rows are bad, **Import N valid rows (skip invalid)** imports the good rows in one transaction
  (`?skipInvalid=1`, also with `dryRun=1`) and skips the rest. The answer gives `validCount`, `skippedCount` and
  `skipped` (the first 1,000 skipped rows: line, original values, reasons) plus the file's `header`; the page turns that
  into **Download skipped rows**, a CSV of the original values with an `error` column, to fix and import again.
  Problems with the file itself (unreadable, missing required or ambiguous columns) still refuse it, with status 422.
* Picking a file runs **Check file** (a dry run, `?dryRun=1`) by itself: it shows problems, which header each column
  was read from, ignored columns and a preview of the first rows as they will be stored. **Check file** can be run again;
  **Import** works with or without it. **Download template** gives a CSV with the right headers.
* Samples: `samples/customers.csv` (valid for the seeded database) and `samples/customers-invalid.csv`.

### Form responses

* **CSV**: Google Forms → Responses → Download responses (.csv); Microsoft Forms → Open in Excel → save as CSV.
  The identifier header is the form's identifier column name, or Email / Email Address. Timestamp-like and
  metadata headers (ID, Start time, Name, …) and headers named like database columns are ignored; each other
  header fills the view column with that name or key. With **Add view columns** a missing column is created with a
  guessed type (number, date, checkbox, else text). The latest response per person wins. Rows outside the view,
  without a match or with values that don't fit the column are skipped and can be downloaded as CSV.
* **Webhook** `POST /api/forms/:token/responses` with `{ identifier, answers: { "<question title or column key>": value } }`
  (no session; the token in the URL is the secret, stored hashed, shown once and replaceable with a new one;
  64 KB body, 120 requests a minute per token). The Forms dialog gives a Google Apps Script (`onFormSubmit`) and Power
  Automate steps (its HTTP action is a premium connector). The server must be reachable from the internet
  (Google/Microsoft can't call `localhost`).
* Not built (needs Google/Microsoft OAuth): reading responses or creating forms through their APIs, a
  "form status" column (sent / opened / answered).

### Messaging providers

Sending goes through a small provider layer in `src/lib/actions/`:

* `providers/types.ts`: the `MessageProvider` interface (`send({ channel, to, subject, body })`).
* `providers/mock.ts`: the default. It sends nothing, logs to the server console and records each message
  in the outbox, so the whole flow works without accounts.
* `registry.ts`: picks a provider per channel from `EMAIL_PROVIDER`, `SMS_PROVIDER`, `WHATSAPP_PROVIDER`.

To use a real service (SMTP/SendGrid/SES for email, Twilio/Vonage for SMS, WhatsApp Cloud API or Twilio for
WhatsApp), implement `MessageProvider` in a new file, register it in `registry.ts`, add its keys to
`.env.local`, and set the channel's `*_PROVIDER` variable to its name.

Actions currently run inside the request (fine for thousands of rows, capped at 10,000 per run). For larger
sends, move `runViewAction` behind a job queue.

## Accounts and workspaces

- Every database, and everything in it (columns, rows, views, indexes, runs), belongs to one **workspace**.
  `nf_databases.workspace_id` is the tenant key; `action_runs` carries a copy so the outbox needs no join.
- Each account gets its own workspace on sign-up and can create more and switch between them (header menu).
  Owners add existing accounts by email on the **Members** page; members see and edit everything in the
  workspace; only owners manage members and rename it. A workspace always keeps at least one owner.
- Sessions: a random token in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production), 30 days. Only its
  SHA-256 is stored. Passwords use scrypt (`src/lib/passwords.ts`). Failed logins are limited per email
  (10 per 15 minutes, in memory per server process).
- Every API route goes through `handler()` in `src/lib/api.ts`, which requires a signed-in member of a
  workspace and refuses cross-site writes. Routes then check ids with `src/lib/access.ts`; anything in
  another workspace answers 404, the same as a missing id. `tests/api/tenancy.test.ts` calls every data
  route as a signed-out user and as a user of another workspace.
- `src/proxy.ts` sends pages to `/login` when there is no session cookie (the API answers 401 itself).

## API

All routes except sign-up and login need the session cookie.

| Method & path | Purpose |
| --- | --- |
| `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout` | Accounts and sessions |
| `GET /api/auth/me`, `POST /api/auth/workspace` | Who am I (user, workspace, all workspaces) / switch workspace |
| `GET/POST /api/workspaces`, `PATCH /api/workspaces/current` | List / create workspaces, rename the current one |
| `GET/POST /api/workspaces/members`, `PATCH/DELETE /api/workspaces/members/:userId` | Members: add by email, change role, remove or leave |
| `GET/POST /api/databases` | List / create (with columns) |
| `GET/PATCH/DELETE /api/databases/:id` | Database with its columns and views |
| `POST /api/databases/:id/columns`, `PATCH/DELETE …/columns/:columnId` | Manage columns |
| `POST /api/databases/:id/records/query` | `{ filter, sorts, page, pageSize, viewId? }` → `{ records, total }`; with `viewId` each record has `viewData` |
| `POST /api/databases/:id/records`, `PATCH/DELETE …/records/:recordId`, `POST …/records/delete` | Row CRUD, bulk delete |
| `POST /api/databases/:id/import[?dryRun=1]` | Multipart `file` upload |
| `GET /api/databases/:id/template` | CSV template |
| `GET /api/databases/:id/export?viewId=…` (or `?filter=…&sorts=…`, also together) | Streamed CSV export; a view's export includes its own columns |
| `GET/POST /api/databases/:id/views`, `GET/PATCH/DELETE /api/views/:viewId` | Saved views. DELETE removes the view with all its data (own columns and values, forms, view templates, saved and sent actions with their messages) in one transaction and answers `{ deleted: {…counts} }`; 409 while one of its sends is queued or running. Database rows are kept. |
| `POST /api/databases/:id/views` with `fromViewId` | A view made as the next step of another: `filter` is only this step's conditions and is stored ANDed after a locked snapshot of the source view's filter (`parentViewId`, `parentFilter`). `carryColumns` (default true) copies the source view's own columns with the same keys; `copyValues` (default true) also copies their values. Copies are independent; the parent can't be changed later. |
| Row limit | `rowLimit` on a view (1–1,000,000, null for none) keeps only the first N rows of its filter in its sort order (by id without sorts). It applies to the grid, counts, export (`&limit=`), actions (stored with the run) and form matching. `POST …/records/query` takes `limit`. A step of a limited view stays inside its rows (`parentScope`). |
| `GET /api/views/:viewId/impact` | What deleting the view would remove (the same counts, plus `activeRuns`) |
| `POST /api/views/:viewId/columns`, `PATCH/DELETE …/columns/:columnId` | The view's own columns |
| `GET/POST /api/views/:viewId/columns/:columnId/merge` | Merge a view column into the database. GET previews (`case: new|conflict`, filled/overwritten/unchanged/skipped counts); POST `{ force?, removeFromView? }` adds a database column (or, with `force`, writes into the existing one of the same key or name; 409 without it), copies the view's non-empty values into the rows in one transaction and keeps the lookup index current. |
| `PUT /api/views/:viewId/cells` | `{ cells: [{ recordId, columnKey, value }] }` (up to 500, all or nothing; empty clears) |
| `GET/POST /api/views/:viewId/forms`, `PATCH/DELETE …/forms/:formId` | The view's linked forms (POST answers the webhook `token` once) |
| `POST /api/views/:viewId/forms/:formId/token` | New webhook token (the old one stops working) |
| `POST /api/views/:viewId/forms/:formId/responses[?dryRun=1&createColumns=1]` | Multipart `file`: responses CSV into view columns |
| `POST /api/forms/:token/responses` | Public webhook: `{ identifier, answers }` |
| `GET /api/templates[?viewId=]`, `POST /api/templates`, `GET/PATCH/DELETE /api/templates/:templateId` | Message templates (`{ name, channel, subject, body, viewId?, formId? }`) |
| `GET/POST /api/views/:viewId/actions` | Run history / run `{ name?, templateId?, channel, recipientKey, subject?, body, dedupe }` |
| `GET /api/runs[?status=draft]`, `GET /api/runs/:runId` | Outbox (drafts only with `?status=draft`) |
| `POST /api/views/:viewId/actions?save=1`, `PATCH/DELETE /api/runs/:runId`, `POST /api/runs/:runId/send` | Save an action, edit or delete it while unsent, send it (409 once sent) |
| `GET /api/providers` | Which provider each channel uses |

## Project layout

```
src/db/schema.ts           Drizzle tables (users, workspaces, nf_databases, nf_columns, nf_views, nf_view_columns, nf_view_forms, nf_email_templates, records, …)
drizzle/                   generated SQL migrations
scripts/                   migrate + seed (run with tsx)
src/lib/types.ts           shared types, column types, operators per type
src/lib/values.ts          value parsing/validation per column type
src/lib/filters.ts         filter tree -> Drizzle SQL
src/lib/repo.ts            data access (Drizzle queries)
src/lib/csv.ts             import validation, template, export
src/lib/actions/           provider interface, mock provider, registry, runner
src/app/api/               route handlers
src/app/ & src/components/ UI (grid, filter builder, views, import, actions, outbox)
```

## Not included yet

No email verification, password reset or invitations for people without an account (they sign up first,
then an owner adds them). The login limit is per server process. A view's own columns can't change type
(database columns can, see below).
