import { MySqlDialect } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import { records, uuid } from "@/db/schema";
import { idSchema, queryInput, switchWorkspaceInput } from "@/lib/schemas";
import { bytesToUuid, isUuid, normalizeUuid, requireUuid, uuidToBytes, uuidv7, uuidv7Time } from "@/lib/uuid";
import { uuidSql } from "@/lib/uuid-sql";
import { tid } from "../helpers/ids";

const V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const render = (q: Parameters<MySqlDialect["sqlToQuery"]>[0]) => new MySqlDialect().sqlToQuery(q);

describe("uuidv7", () => {
  it("makes lowercase RFC 9562 version 7 ids with the creation time in the first 48 bits", () => {
    const at = Date.UTC(2026, 11, 12, 9, 30);
    const id = uuidv7(at + 5000); // later than any id made so far in this file
    expect(id).toMatch(V7);
    expect(uuidv7Time(id)).toBe(at + 5000);
  });

  it("never repeats and always increases, also within one millisecond and when the clock goes back", () => {
    const ids = Array.from({ length: 5000 }, () => uuidv7(Date.UTC(2030, 0, 1)));
    ids.push(uuidv7(Date.UTC(2029, 0, 1))); // clock stepped back a year
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i++) expect(ids[i] > ids[i - 1], `${ids[i - 1]} < ${ids[i]}`).toBe(true);
    expect(ids.every((x) => V7.test(x))).toBe(true);
  });

  it("sorts the same as text and as the 16 bytes MySQL compares", () => {
    const ids = Array.from({ length: 50 }, (_, i) => uuidv7(Date.UTC(2031, 0, 1) + (i % 3)));
    const byBytes = [...ids].sort((a, b) => Buffer.compare(uuidToBytes(a), uuidToBytes(b)));
    expect(byBytes).toEqual(ids);
  });
});

describe("id checks", () => {
  it("isUuid accepts any RFC 9562 UUID and nothing else, old integer ids included", () => {
    expect(isUuid("01890a5d-ac96-774b-bcce-b302099a8057")).toBe(true);
    expect(isUuid("01890A5D-AC96-774B-BCCE-B302099A8057")).toBe(true);
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true); // v4
    for (const bad of ["1", 1, "", null, undefined, "abc", "01890a5d-ac96-774b-bcce-b302099a805", "01890a5d-ac96-774b-bcce-b302099a8057x", "01890a5dac96774bbcceb302099a8057", "00000000-0000-0000-0000-000000000000", "01890a5d-ac96-774b-ccce-b302099a8057"]) {
      expect(isUuid(bad), String(bad)).toBe(false);
    }
  });

  it("normalizeUuid lowercases, and gives null for anything else", () => {
    expect(normalizeUuid("01890A5D-AC96-774B-BCCE-B302099A8057")).toBe("01890a5d-ac96-774b-bcce-b302099a8057");
    expect(normalizeUuid("42")).toBeNull();
    expect(normalizeUuid(42)).toBeNull();
  });

  it("requireUuid reads a payload id or throws", () => {
    expect(requireUuid(tid(3).toUpperCase(), "runId")).toBe(tid(3));
    expect(() => requireUuid(3, "runId")).toThrow("runId is not a valid id");
    expect(() => requireUuid(undefined, "columnId")).toThrow("columnId is not a valid id");
  });

  it("idSchema validates and lowercases ids in request bodies", () => {
    expect(idSchema.parse(` ${tid(1).toUpperCase()} `)).toBe(tid(1));
    expect(idSchema.safeParse(1).success).toBe(false);
    expect(idSchema.safeParse("1").success).toBe(false);
    expect(switchWorkspaceInput.safeParse({ workspaceId: 7 }).success).toBe(false);
    expect(queryInput.parse({ viewId: tid(9) }).viewId).toBe(tid(9));
    expect(queryInput.safeParse({ viewId: 9 }).success).toBe(false);
  });
});

describe("bytes", () => {
  it("round-trips a UUID through its 16 bytes", () => {
    const id = uuidv7();
    const bytes = uuidToBytes(id);
    expect(bytes).toHaveLength(16);
    expect(bytes.toString("hex")).toBe(id.replace(/-/g, ""));
    expect(bytesToUuid(bytes)).toBe(id);
    expect(bytesToUuid(uuidToBytes(id.toUpperCase()))).toBe(id);
  });

  it("refuses what isn't a UUID or 16 bytes", () => {
    expect(() => uuidToBytes("12")).toThrow(TypeError);
    expect(() => bytesToUuid(Buffer.alloc(15))).toThrow(TypeError);
  });
});

describe("the uuid column type (src/db/schema.ts)", () => {
  it("is BINARY(16) in MySQL and a string in the app", () => {
    const col = records.id;
    expect(col.getSQLType()).toBe("binary(16)");
    expect(col.mapToDriverValue(tid(5))).toEqual(uuidToBytes(tid(5)));
    expect(col.mapFromDriverValue(uuidToBytes(tid(5)))).toBe(tid(5));
    expect(typeof uuid).toBe("function");
  });

  it("makes the primary key in the app when a row is inserted", () => {
    const id = records.id.defaultFn!();
    expect(id).toMatch(V7);
  });
});

describe("uuidSql", () => {
  it("sends an id inside raw sql as its 16 bytes", () => {
    const q = render(uuidSql(tid(7)));
    expect(q.sql).toBe("?");
    expect(q.params).toEqual([uuidToBytes(tid(7))]);
  });

  it("refuses a value that isn't a UUID instead of comparing it as text", () => {
    expect(() => render(uuidSql("42"))).toThrow(TypeError);
  });
});
