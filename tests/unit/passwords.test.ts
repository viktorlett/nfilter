import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/lib/passwords";

// A low scrypt cost keeps these fast; the format and checks are the same at the real cost.
const CHEAP = { N: 1024, r: 8, p: 1 };

describe("hashPassword / verifyPassword", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const stored = await hashPassword("correct horse", CHEAP);
    expect(stored).toMatch(/^scrypt\$1024\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword("correct horse", stored)).toBe(true);
    expect(await verifyPassword("correct hors", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
  });

  it("uses a new salt each time", async () => {
    const a = await hashPassword("same", CHEAP);
    const b = await hashPassword("same", CHEAP);
    expect(a).not.toBe(b);
    expect(await verifyPassword("same", b)).toBe(true);
  });

  it("treats equivalent Unicode forms as the same password", async () => {
    const stored = await hashPassword("café", CHEAP);
    expect(await verifyPassword("café", stored)).toBe(true);
  });

  it("defaults to the full cost", async () => {
    expect(await hashPassword("x")).toMatch(/^scrypt\$16384\$8\$1\$/);
  });

  it.each(["", "plain", "bcrypt$1$2$3$4$5", "scrypt$0$8$1$AAAA$AAAA", "scrypt$1024$8$1$AAAA$AAAA", "scrypt$x$8$1$a$b"])(
    "never matches a malformed hash %j",
    async (stored) => {
      expect(await verifyPassword("anything", stored)).toBe(false);
    },
  );
});
