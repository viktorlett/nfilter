import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import * as signup from "@/app/api/auth/signup/route";
import * as login from "@/app/api/auth/login/route";
import * as logout from "@/app/api/auth/logout/route";
import * as me from "@/app/api/auth/me/route";
import * as dbs from "@/app/api/databases/route";
import { databases, sessions, users, workspaces } from "@/db/schema";
import { db } from "@/lib/db";
import { MAX_FAILURES } from "@/lib/login-limit";
import { TEST_PASSWORD, testUser } from "../helpers/auth";
import { call } from "../helpers/http";
import { resetDb } from "../helpers/db";

const NEW = { email: "New.Person@Example.com", name: "New Person", password: "a long password" };

/** Turns a Set-Cookie header into the Cookie header a browser would send back. */
const cookieFrom = (res: { headers: Headers }) => res.headers.get("set-cookie")!.split(";")[0];

describe("POST /api/auth/signup", () => {
  it("creates the account and its own workspace, and signs it in", async () => {
    const res = await call(signup.POST, { method: "POST", json: NEW, cookie: null });
    expect(res.status).toBe(201);
    expect(res.data.user).toMatchObject({ email: "new.person@example.com", name: "New Person" });
    expect(res.headers.get("set-cookie")).toMatch(/^nf_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax/);

    const who = await call(me.GET, { cookie: cookieFrom(res) });
    expect(who.status).toBe(200);
    expect(who.data.user.email).toBe("new.person@example.com");
    expect(who.data.workspace).toEqual({ id: res.data.workspaceId, name: "New Person's workspace", role: "owner" });
    expect(who.data.workspaces).toHaveLength(1);
    // A new account doesn't see the test user's workspace.
    expect(res.data.workspaceId).not.toBe(testUser().workspaceId);
  });

  it("stores a password hash and only a hash of the session token", async () => {
    const res = await call(signup.POST, { method: "POST", json: NEW, cookie: null });
    const [user] = await db().select().from(users).where(sql`${users.email} = 'new.person@example.com'`);
    expect(user.passwordHash).toMatch(/^scrypt\$/);
    expect(user.passwordHash).not.toContain(NEW.password);
    const token = cookieFrom(res).split("=")[1];
    const stored = await db().select().from(sessions);
    expect(stored.some((s) => s.tokenHash === token)).toBe(false);
  });

  it("rejects an email that is taken, in any letter case", async () => {
    const res = await call(signup.POST, { method: "POST", json: { ...NEW, email: "TESTER@example.com" }, cookie: null });
    expect(res.status).toBe(409);
    expect(res.data.error).toMatch(/already exists/);
  });

  it.each([
    [{ ...NEW, email: "nope" }, /valid email/],
    [{ ...NEW, password: "short" }, /at least 8/],
    [{ ...NEW, name: " " }, /Name is required/],
  ])("validates input %#", async (json, message) => {
    const res = await call(signup.POST, { method: "POST", json, cookie: null });
    expect(res.status).toBe(400);
    expect(res.data.error).toMatch(message);
  });

  it("gives the very first account the data that existed before accounts", async () => {
    await resetDb(); // no users at all, like right after the migration
    const [{ id: ws }] = await db().insert(workspaces).values({ name: "My workspace" }).$returningId();
    await db().insert(databases).values({ workspaceId: ws, name: "Old data" });

    const first = await call(signup.POST, { method: "POST", json: NEW, cookie: null });
    expect(first.data.workspaceId).toBe(ws);
    const list = await call(dbs.GET, { cookie: cookieFrom(first) });
    expect(list.data.map((d: { name: string }) => d.name)).toEqual(["Old data"]);

    // The second account gets its own empty workspace.
    const second = await call(signup.POST, { method: "POST", json: { ...NEW, email: "two@example.com" }, cookie: null });
    expect(second.data.workspaceId).not.toBe(ws);
    expect((await call(dbs.GET, { cookie: cookieFrom(second) })).data).toEqual([]);
  });
});

describe("POST /api/auth/login", () => {
  it("signs in with the right password", async () => {
    const res = await call(login.POST, { method: "POST", json: { email: " Tester@Example.com ", password: TEST_PASSWORD }, cookie: null });
    expect(res.status).toBe(200);
    const who = await call(me.GET, { cookie: cookieFrom(res) });
    expect(who.data.user.email).toBe("tester@example.com");
    expect(who.data.workspace.id).toBe(testUser().workspaceId);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const wrong = await call(login.POST, { method: "POST", json: { email: "tester@example.com", password: "nope nope" }, cookie: null });
    const unknown = await call(login.POST, { method: "POST", json: { email: "ghost@example.com", password: "nope nope" }, cookie: null });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.data.error).toBe("Wrong email or password");
    expect(unknown.data.error).toBe(wrong.data.error);
    expect(wrong.headers.get("set-cookie")).toBeNull();
  });

  it(`refuses further attempts after ${MAX_FAILURES} failures, even with the right password`, async () => {
    for (let i = 0; i < MAX_FAILURES; i++) {
      await call(login.POST, { method: "POST", json: { email: "tester@example.com", password: "wrong pass" }, cookie: null });
    }
    const res = await call(login.POST, { method: "POST", json: { email: "tester@example.com", password: TEST_PASSWORD }, cookie: null });
    expect(res.status).toBe(429);
  });
});

describe("sessions", () => {
  it("logout ends the session and clears the cookie", async () => {
    const res = await call(logout.POST, { method: "POST" });
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/^nf_session=; .*Max-Age=0/);
    expect((await call(me.GET)).status).toBe(401);
    expect((await call(dbs.GET)).status).toBe(401);
  });

  it("logout without a session still clears the cookie", async () => {
    expect((await call(logout.POST, { method: "POST", cookie: null })).status).toBe(204);
  });

  it("rejects expired, unknown and missing sessions", async () => {
    await db().update(sessions).set({ expiresAt: sql`DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 SECOND)` });
    expect((await call(me.GET)).status).toBe(401);
    expect((await call(me.GET, { cookie: "nf_session=made-up" })).status).toBe(401);
    const none = await call(me.GET, { cookie: null });
    expect(none.status).toBe(401);
    expect(none.data.error).toBe("Sign in to continue");
  });

  it("ends when the user is deleted", async () => {
    await db().delete(users);
    expect((await call(me.GET)).status).toBe(401);
  });
});
