import { afterEach, describe, expect, it, vi } from "vitest";
import { clearedSessionCookie, hashToken, normalizeEmail, readCookie, sessionCookie } from "@/lib/auth";
import { clearFailures, isLocked, MAX_FAILURES, recordFailure, resetLoginLimits, WINDOW_MS } from "@/lib/login-limit";

afterEach(() => {
  vi.unstubAllEnvs();
  resetLoginLimits();
});

describe("readCookie", () => {
  it.each([
    ["nf_session=abc", "abc"],
    ["a=1; nf_session=abc; b=2", "abc"],
    ["  nf_session = a%20b ", "a b"],
    ["nf_session_x=1; x_nf_session=2", null],
    ["nf_session=%E0%A4%A", null],
    ["", null],
  ])("%j -> %j", (header, expected) => {
    expect(readCookie(header, "nf_session")).toBe(expected);
  });

  it("handles a missing header", () => {
    expect(readCookie(null, "nf_session")).toBeNull();
  });
});

describe("session cookies", () => {
  it("are httpOnly, SameSite=Lax and last 30 days", () => {
    expect(sessionCookie("tok")).toBe("nf_session=tok; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000");
    expect(clearedSessionCookie()).toBe("nf_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  });

  it("are Secure in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(sessionCookie("tok")).toMatch(/; Secure$/);
    expect(clearedSessionCookie()).toMatch(/; Secure$/);
  });
});

describe("helpers", () => {
  it("normalizes emails", () => {
    expect(normalizeEmail("  An@Example.COM ")).toBe("an@example.com");
  });

  it("hashes tokens with SHA-256 hex", () => {
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("login limit", () => {
  it("locks an email after MAX_FAILURES failures within the window", () => {
    const t = 1_000_000;
    for (let i = 0; i < MAX_FAILURES - 1; i++) recordFailure("a@x.com", t);
    expect(isLocked("a@x.com", t)).toBe(false);
    recordFailure("a@x.com", t);
    expect(isLocked("a@x.com", t)).toBe(true);
    expect(isLocked("b@x.com", t)).toBe(false);
    expect(isLocked("a@x.com", t + WINDOW_MS)).toBe(false);
  });

  it("is cleared by a successful login", () => {
    for (let i = 0; i < MAX_FAILURES; i++) recordFailure("a@x.com");
    clearFailures("a@x.com");
    expect(isLocked("a@x.com")).toBe(false);
  });
});
