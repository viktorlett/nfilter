import { describe, expect, it } from "vitest";
import { MISSING_ID } from "../helpers/ids";
import * as me from "@/app/api/auth/me/route";
import * as switchWs from "@/app/api/auth/workspace/route";
import * as dbs from "@/app/api/databases/route";
import * as current from "@/app/api/workspaces/current/route";
import * as members from "@/app/api/workspaces/members/route";
import * as member from "@/app/api/workspaces/members/[userId]/route";
import * as workspaces from "@/app/api/workspaces/route";
import { createUser, sessionFor, testUser } from "../helpers/auth";
import { seedCustomers } from "../helpers/db";
import { call } from "../helpers/http";

/** Adds `email` to the test user's workspace and returns a session for them that works in it. */
async function addToMyWorkspace(email: string, role: "owner" | "member" = "member") {
  const other = await createUser(email);
  const res = await call(members.POST, { method: "POST", json: { email, role } });
  expect(res.status).toBe(201);
  return { ...other, cookie: await sessionFor(other.userId, testUser().workspaceId) };
}

describe("workspaces", () => {
  it("creates a workspace, switches to it, and switches back", async () => {
    await seedCustomers();
    const created = await call(workspaces.POST, { method: "POST", json: { name: "Marketing" } });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: "Marketing", role: "owner" });

    // Creating switches the session: the new workspace is empty.
    expect((await call(me.GET)).data.workspace.name).toBe("Marketing");
    expect((await call(dbs.GET)).data).toEqual([]);

    const list = await call(workspaces.GET);
    expect(list.data.map((w: { name: string }) => w.name)).toEqual(["Tester's workspace", "Marketing"]);

    await call(switchWs.POST, { method: "POST", json: { workspaceId: testUser().workspaceId } });
    expect((await call(dbs.GET)).data.map((d: { name: string }) => d.name)).toEqual(["Customers"]);
  });

  it("can't switch to a workspace the user isn't in", async () => {
    const other = await createUser("other@example.com");
    const res = await call(switchWs.POST, { method: "POST", json: { workspaceId: other.workspaceId } });
    expect(res.status).toBe(404);
    expect((await call(me.GET)).data.workspace.id).toBe(testUser().workspaceId);
  });

  it("renames the current workspace (owners only)", async () => {
    const res = await call(current.PATCH, { method: "PATCH", json: { name: "Sales" } });
    expect(res.status).toBe(200);
    expect((await call(me.GET)).data.workspace.name).toBe("Sales");
    const m = await addToMyWorkspace("m@example.com");
    expect((await call(current.PATCH, { method: "PATCH", json: { name: "Mine" }, cookie: m.cookie })).status).toBe(403);
  });
});

describe("members", () => {
  it("adds an existing account, which then sees the workspace's data", async () => {
    const id = await seedCustomers();
    const m = await addToMyWorkspace("Colleague@example.com");
    const list = await call(members.GET);
    expect(list.data.map((x: { email: string; role: string }) => [x.email, x.role])).toEqual([
      ["tester@example.com", "owner"],
      ["colleague@example.com", "member"],
    ]);
    const theirs = await call(dbs.GET, { cookie: m.cookie });
    expect(theirs.data.map((d: { id: string }) => d.id)).toEqual([id]);
    const who = await call(me.GET, { cookie: m.cookie });
    // Listed by workspace id: the test user's (older) first, then their own.
    expect(who.data.workspaces.map((w: { role: string }) => w.role)).toEqual(["member", "owner"]);
  });

  it.each([
    [{ email: "ghost@example.com" }, 404, /No account uses that email/],
    [{ email: "tester@example.com" }, 409, /already a member/],
    [{ email: "bad" }, 400, /valid email/],
  ])("rejects adding %j", async (json, status, message) => {
    const res = await call(members.POST, { method: "POST", json });
    expect(res.status).toBe(status);
    expect(res.data.error).toMatch(message);
  });

  it("lets only owners manage members", async () => {
    const m = await addToMyWorkspace("m@example.com");
    await createUser("x@example.com");
    expect((await call(members.POST, { method: "POST", json: { email: "x@example.com" }, cookie: m.cookie })).status).toBe(403);
    expect((await call(member.DELETE, { method: "DELETE", params: { userId: testUser().userId }, cookie: m.cookie })).status).toBe(403);
    expect((await call(member.PATCH, { method: "PATCH", params: { userId: m.userId }, json: { role: "owner" }, cookie: m.cookie })).status).toBe(403);
    // Members can still read the member list.
    expect((await call(members.GET, { cookie: m.cookie })).status).toBe(200);
  });

  it("changes roles but never leaves a workspace without an owner", async () => {
    const m = await addToMyWorkspace("m@example.com");
    const demoteSelf = await call(member.PATCH, { method: "PATCH", params: { userId: testUser().userId }, json: { role: "member" } });
    expect(demoteSelf.status).toBe(400);
    expect(demoteSelf.data.error).toMatch(/at least one owner/);

    expect((await call(member.PATCH, { method: "PATCH", params: { userId: m.userId }, json: { role: "owner" } })).status).toBe(200);
    expect((await call(member.PATCH, { method: "PATCH", params: { userId: testUser().userId }, json: { role: "member" } })).status).toBe(200);
    expect((await call(members.GET)).data.map((x: { role: string }) => x.role)).toEqual(["member", "owner"]);
    expect((await call(member.PATCH, { method: "PATCH", params: { userId: MISSING_ID }, json: { role: "owner" }, cookie: m.cookie })).status).toBe(404);
  });

  it("removes a member, who then loses access", async () => {
    const id = await seedCustomers();
    const m = await addToMyWorkspace("m@example.com");
    expect((await call(member.DELETE, { method: "DELETE", params: { userId: m.userId } })).status).toBe(204);
    // Their session falls back to their own workspace, which doesn't hold the database.
    const theirs = await call(dbs.GET, { cookie: m.cookie });
    expect(theirs.data.map((d: { id: string }) => d.id)).not.toContain(id);
    expect((await call(me.GET, { cookie: m.cookie })).data.workspace.id).toBe(m.workspaceId);
  });

  it("lets a member leave, but not the last owner", async () => {
    const m = await addToMyWorkspace("m@example.com");
    expect((await call(member.DELETE, { method: "DELETE", params: { userId: m.userId }, cookie: m.cookie })).status).toBe(204);
    const last = await call(member.DELETE, { method: "DELETE", params: { userId: testUser().userId } });
    expect(last.status).toBe(400);
  });

  it("answers 403 on data routes for a user who belongs to no workspace", async () => {
    const m = await addToMyWorkspace("m@example.com");
    // Remove them from their own workspace too (they own it, so make the test user leave nothing behind).
    const { db } = await import("@/lib/db");
    const { workspaceMembers } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    await db().delete(workspaceMembers).where(eq(workspaceMembers.userId, m.userId));
    const res = await call(dbs.GET, { cookie: m.cookie });
    expect(res.status).toBe(403);
    const who = await call(me.GET, { cookie: m.cookie });
    expect(who.status).toBe(200);
    expect(who.data.workspace).toBeNull();
  });
});
