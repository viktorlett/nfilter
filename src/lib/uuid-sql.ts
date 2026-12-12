import { sql, type SQL } from "drizzle-orm";
import { uuidToBytes } from "./uuid";

/**
 * A UUID as a parameter of raw `sql`: sent as its 16 bytes, to compare with a BINARY(16) id column.
 * Drizzle's eq/inArray/insert convert ids on their own (src/db/schema.ts); a bare string inside `sql` would not.
 */
export function uuidSql(id: string): SQL {
  return sql`${sql.param(id, { mapToDriverValue: uuidToBytes })}`;
}

