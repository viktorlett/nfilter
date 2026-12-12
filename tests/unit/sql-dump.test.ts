import { describe, expect, it } from "vitest";
import { insertStatement, sqlLiteral } from "@/lib/sql-dump";
import { uuidToBytes } from "@/lib/uuid";
import { tid } from "../helpers/ids";

describe("sqlLiteral", () => {
  it("writes NULL, numbers, escaped text and binary ids as hex", () => {
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(undefined)).toBe("NULL");
    expect(sqlLiteral(42)).toBe("42");
    expect(sqlLiteral("12345678901234567890.5")).toBe("'12345678901234567890.5'");
    expect(sqlLiteral(`O'Brien \\ "x"\n`)).toBe(`'O\\'Brien \\\\ \\"x\\"\\n'`);
    expect(sqlLiteral(uuidToBytes(tid(1)))).toBe("X'00000000000070008000000000000001'");
    expect(sqlLiteral('{"a": [1, "b"]}')).toBe(`'{\\"a\\": [1, \\"b\\"]}'`);
  });
});

describe("insertStatement", () => {
  it("makes one multi-row INSERT with quoted names", () => {
    expect(insertStatement("nf_columns", ["id", "key"], [[uuidToBytes(tid(2)), "plan"], [uuidToBytes(tid(3)), null]])).toBe(
      "INSERT INTO `nf_columns` (`id`, `key`) VALUES\n  (X'00000000000070008000000000000002', 'plan'),\n  (X'00000000000070008000000000000003', NULL);\n",
    );
  });
});
