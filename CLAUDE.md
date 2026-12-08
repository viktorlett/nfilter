@AGENTS.md

# nfilter

## Tests are required for every change

Every new or changed method, route handler or API behaviour must come with tests in the same change:
unit tests in `tests/unit/` for `src/lib/` code, API tests in `tests/api/` for `src/app/api/` routes.
Bug fixes start with a failing test. Follow `docs/testing.md` (also available as the `write-tests` skill).

Done means `npm test`, `npm run typecheck` and `npm run lint` all pass.

## Notes

- Rows are JSON in `nf_records.data`, keyed by column key; filters compile to MySQL JSON SQL in `src/lib/filters.ts`.
- Messaging goes through `src/lib/actions/registry.ts`; only the mock provider exists. Ask before adding a paid provider.
