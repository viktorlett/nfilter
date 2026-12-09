import { describe, expect, it } from "vitest";
import { changedMeta, cleanDatabaseMeta } from "@/lib/database-meta";

describe("cleanDatabaseMeta", () => {
  it("trims the name and description", () => {
    expect(cleanDatabaseMeta("  Clients ", "  Paying ones  ")).toEqual({ ok: true, value: { name: "Clients", description: "Paying ones" } });
  });

  it.each(["", "   ", null, undefined])("stores a blank description (%j) as null", (description) => {
    expect(cleanDatabaseMeta("Clients", description)).toEqual({ ok: true, value: { name: "Clients", description: null } });
  });

  it.each([
    ["", { code: "nameRequired", error: "Name is required" }],
    ["   ", { code: "nameRequired", error: "Name is required" }],
    ["x".repeat(192), { code: "nameTooLong", max: 191, error: "Name can be at most 191 characters" }],
  ])("rejects the name %j with a message and a code for the UI", (name, refusal) => {
    expect(cleanDatabaseMeta(name, null)).toEqual({ ok: false, ...refusal });
  });

  it("accepts a name of exactly 191 characters and rejects a 5001-character description", () => {
    expect(cleanDatabaseMeta("x".repeat(191), null).ok).toBe(true);
    expect(cleanDatabaseMeta("A", "d".repeat(5001))).toEqual({
      ok: false,
      code: "descriptionTooLong",
      max: 5000,
      error: "Description can be at most 5000 characters",
    });
  });
});

describe("changedMeta", () => {
  const before = { name: "Customers", description: "All of them" };

  it("returns only what changed", () => {
    expect(changedMeta(before, { name: "Clients", description: "All of them" })).toEqual({ name: "Clients" });
    expect(changedMeta(before, { name: "Customers", description: null })).toEqual({ description: null });
    expect(changedMeta(before, before)).toEqual({});
  });

  it("treats a missing and a null description as the same", () => {
    expect(changedMeta({ name: "A", description: null }, { name: "A", description: null })).toEqual({});
  });
});
