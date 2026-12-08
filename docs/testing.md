
# Writing tests for nfilter

Every change to code in `src/` ships with tests in the same change:

- **New or changed function in `src/lib/`** -> unit test in `tests/unit/`.
- **New or changed route handler in `src/app/api/`** -> API test in `tests/api/`.
- **Bug fix** -> first a test that fails without the fix, then the fix.
- UI components (`src/components/`, page screens) have no automated tests; keep logic out of them and in `src/lib/`, where it can be unit tested.

## Commands

```bash
npm test            # unit + API
npm run test:unit   # no database needed, < 1 s
npm run test:api    # needs MySQL and the nfilter_test database
npx vitest run tests/api/records.test.ts -t "sorts"   # one file / one test
npm run typecheck && npm run lint
```

API tests use `TEST_DATABASE_URL` (default `mysql://nfilter:nfilter@localhost:3306/nfilter_test?allowPublicKeyRetrieval=true`).
The name must end in `_test`; the global setup drops and recreates every `nf_` table there. One-time setup:

```sql
CREATE DATABASE nfilter_test; GRANT ALL ON nfilter_test.* TO 'nfilter'@'localhost';
```

## Layout

```
tests/unit/*.test.ts      pure functions (values, filters, csv, template, providers)
tests/api/*.test.ts       route handlers against real MySQL, one file per resource
tests/helpers/http.ts     call(handler, {...}), csvForm(), cond()/and()/or() filter builders
tests/helpers/db.ts       resetDb() (runs before every API test), seedCustomers(), CUSTOMERS fixture
tests/setup/              global schema setup, next/server mock, server-only stub
```

## Unit test pattern

Import from `@/lib/...` and test inputs and outputs. Use `it.each` for tables of cases.
When adding a column type or operator, extend the existing tables in `values.test.ts` and `filters.test.ts`
(the "placeholders match params" loop in `filters.test.ts` covers every operator automatically).

```ts
import { describe, expect, it } from "vitest";
import { parseValue } from "@/lib/values";

it("parses a percentage", () => {
  expect(parseValue({ type: "percent", required: false, options: [] }, "12%")).toEqual({ ok: true, value: 0.12 });
});
```

## API test pattern

Import the route module and call its exported method with `call()`. Pass route params as `params`,
query strings in `url`, JSON bodies in `json`, uploads in `body: csvForm(text)`.
The database is empty at the start of every test; build what you need with `seedCustomers()` or the API itself.

```ts
import { describe, expect, it } from "vitest";
import * as query from "@/app/api/databases/[id]/records/query/route";
import { and, call, cond } from "../helpers/http";
import { seedCustomers } from "../helpers/db";

describe("POST /api/databases/:id/records/query", () => {
  it("filters by plan", async () => {
    const id = await seedCustomers();
    const res = await call(query.POST, { method: "POST", params: { id }, json: { filter: and(cond("plan", "equals", "Pro")) } });
    expect(res.status).toBe(200);
    expect(res.data.total).toBe(2);
  });
});
```

For every endpoint cover: the success response (status + body shape), each validation error (400),
missing resources (404), and the side effect read back through another endpoint (e.g. after DELETE, GET returns 404).
For filters, compare against the same predicate run in JavaScript over `CUSTOMERS` (see `records.test.ts`).
To test messaging without sending, `vi.spyOn(mockProvider, "send")`; switch providers with `vi.stubEnv("EMAIL_PROVIDER", ...)`.

## Before finishing

1. `npm test` passes, plus `npm run typecheck` and `npm run lint`.
2. The new tests fail if you revert the change (check at least once for bug fixes).
3. Don't skip, `.only`, or loosen an existing assertion to get green; fix the code or explain why the old expectation was wrong.
