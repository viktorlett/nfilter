// Readable, fixed UUIDs for unit tests: tid(1) is 00000000-0000-7000-8000-000000000001. Real ids are UUIDv7
// made by src/lib/uuid.ts; these only need to be valid UUIDs that are easy to tell apart in a failing assertion.
export function tid(n: number): string {
  return `00000000-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
}

/** A valid UUID that no row has: for 404 checks. */
export const MISSING_ID = "01890000-0000-7000-8000-00000000dead";

/** A UUID as a MySQL BINARY(16) literal, for hand-written SQL strings in tests (only ever given real UUIDs). */
export function binSql(id: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error(`Not a UUID: ${id}`);
  return `UUID_TO_BIN('${id}')`;
}
