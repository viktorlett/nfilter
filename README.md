# nfilter

A Notion-style database tool: create databases with your own typed columns, import CSV files that must
follow the database definition, filter rows in a grid, and save filters as named **views**. A saved view is
a dataset you can act on: **send email, SMS, WhatsApp**, or **export CSV**.

Stack: Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · MySQL 8 (`mysql2`) · Zod · Papa Parse.

## Getting started

Requirements: Node.js 20+ and MySQL 8.0+ (JSON functions are required).

```bash
npm install

# 1. Create a MySQL database and user (adjust names/passwords as you like)
mysql -u root -p -e "CREATE DATABASE nfilter; CREATE USER 'nfilter'@'localhost' IDENTIFIED BY 'nfilter'; GRANT ALL ON nfilter.* TO 'nfilter'@'localhost';"

# 2. Configure the connection
cp .env.example .env.local      # then edit DATABASE_URL if needed

# 3. Create the tables, and optionally load a sample "Customers" database (200 rows, 2 views)
npm run db:migrate
npm run db:seed

# 4. Run
npm run dev                     # http://localhost:3000
```

On macOS with Homebrew: `brew install mysql && brew services start mysql`.

## Tests

```bash
npm test            # unit + API tests
npm run test:unit   # pure functions, no database
npm run test:api    # every route handler against a real MySQL test database
```

API tests need a database whose name ends in `_test` (its `nf_` tables are dropped and recreated on each run):

```bash
mysql -u root -p -e "CREATE DATABASE nfilter_test; GRANT ALL ON nfilter_test.* TO 'nfilter'@'localhost';"
```

Override the connection with `TEST_DATABASE_URL` in `.env.local`. Every change must come with unit and API tests;
see `CLAUDE.md` and `docs/testing.md`.

## How it works

| Concept | What it is |
| --- | --- |
| **Database** | A named table you define. Each has any number of typed columns. |
| **Column** | `text`, `number`, `email`, `phone`, `date` (YYYY-MM-DD), `boolean` (checkbox) or `select` (fixed options). Columns can be required. Each gets a `key` (e.g. `full_name`) used in message templates. |
| **Row** | Stored as a JSON document in `nf_records.data`, keyed by column key. Values are validated and normalized against the column type on every write (emails lowercased, phones stripped to `+digits`, select values matched to their option). |
| **Filter** | A tree of conditions joined by AND/OR, with nested groups. Operators depend on column type (contains, is, >, before, is any of, is empty, …). It compiles to a parameterized MySQL `WHERE` over `JSON_EXTRACT`. |
| **View** | A saved filter + sort. A database has many views; they show as tabs above the grid. |
| **Action** | Runs on a saved view: every row the view matches at that moment. Email / SMS / WhatsApp use message templates like `Hi {{full_name}}`; results land in the **Outbox**. |

### CSV import rules

* The header row must use the database's column names (or keys), case-insensitive, in any order.
* Unknown headers are rejected, required columns must be present, optional columns may be left out.
* Every cell is checked against its column type. The import is all-or-nothing: if any line is invalid,
  nothing is imported and you get a list of problems by line and column.
* **Check file** validates without importing. **Download template** gives a CSV with the right headers.
* Samples: `samples/customers.csv` (valid for the seeded database) and `samples/customers-invalid.csv`.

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

## API

| Method & path | Purpose |
| --- | --- |
| `GET/POST /api/databases` | List / create (with columns) |
| `GET/PATCH/DELETE /api/databases/:id` | Database with its columns and views |
| `POST /api/databases/:id/columns`, `PATCH/DELETE …/columns/:columnId` | Manage columns |
| `POST /api/databases/:id/records/query` | `{ filter, sorts, page, pageSize }` → `{ records, total }` |
| `POST /api/databases/:id/records`, `PATCH/DELETE …/records/:recordId`, `POST …/records/delete` | Row CRUD, bulk delete |
| `POST /api/databases/:id/import[?dryRun=1]` | Multipart `file` upload |
| `GET /api/databases/:id/template` | CSV template |
| `GET /api/databases/:id/export?viewId=…` (or `?filter=…&sorts=…`) | Streamed CSV export |
| `GET/POST /api/databases/:id/views`, `GET/PATCH/DELETE /api/views/:viewId` | Saved views |
| `GET/POST /api/views/:viewId/actions` | Run history / run `{ channel, recipientKey, subject?, body, dedupe }` |
| `GET /api/runs`, `GET /api/runs/:runId` | Outbox |
| `GET /api/providers` | Which provider each channel uses |

## Project layout

```
db/schema.sql              tables (nf_databases, nf_columns, nf_records, nf_views, nf_action_runs, nf_action_messages)
scripts/                   migrate + seed
src/lib/types.ts           shared types, column types, operators per type
src/lib/values.ts          value parsing/validation per column type
src/lib/filters.ts         filter tree -> SQL
src/lib/repo.ts            data access
src/lib/csv.ts             import validation, template, export
src/lib/actions/           provider interface, mock provider, registry, runner
src/app/api/               route handlers
src/app/ & src/components/ UI (grid, filter builder, views, import, actions, outbox)
```

## Not included yet

No user accounts or authentication: anyone who can reach the app can use every database. Add auth before
exposing it beyond your machine. A column's type can't be changed after creation.
