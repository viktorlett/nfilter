import { describe, expect, it } from "vitest";
import { serverErrorMessage } from "@/lib/errors";

describe("serverErrorMessage", () => {
  it("says to migrate when a table or column is missing, even when wrapped by Drizzle", () => {
    const mysql = Object.assign(new Error("Table 'nfilter.nf_view_forms' doesn't exist"), {
      code: "ER_NO_SUCH_TABLE",
      sqlMessage: "Table 'nfilter.nf_view_forms' doesn't exist",
    });
    const drizzle = Object.assign(new Error("Failed query: select `id` from `nf_view_forms`"), { cause: mysql });
    expect(serverErrorMessage(drizzle)).toBe(
      `The database is not up to date (Table 'nfilter.nf_view_forms' doesn't exist). Run "npm run db:migrate", then restart the server.`,
    );
    expect(serverErrorMessage(Object.assign(new Error("x"), { code: "ER_BAD_FIELD_ERROR" }))).toMatch(/^The database is not up to date \(ER_BAD_FIELD_ERROR\)/);
  });

  it("keeps other messages", () => {
    expect(serverErrorMessage(new Error("boom"))).toBe("boom");
    expect(serverErrorMessage(new Error(""))).toBe("Server error");
    expect(serverErrorMessage(undefined)).toBe("Server error");
  });
});
