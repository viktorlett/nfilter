import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { sessions, users, workspaceMembers, workspaces } from "@/db/schema";
import type { Auth, Role, Session } from "./auth";
import { normalizeEmail } from "./auth";
import { db } from "./db";
import { badRequest, conflict, forbidden, notFound } from "./errors";

export interface WorkspaceSummary {
  id: string;
  name: string;
  role: Role;
}

export interface Member {
  userId: string;
  email: string;
  name: string;
  role: Role;
}

export async function listWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
  return db()
    .select({ id: workspaces.id, name: workspaces.name, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(eq(workspaceMembers.userId, userId))
    .orderBy(asc(workspaces.id));
}

/** Creates a workspace owned by the user and switches the session to it. */
export async function createWorkspace(session: Session, name: string): Promise<WorkspaceSummary> {
  const id = await db().transaction(async (tx) => {
    const [{ id }] = await tx.insert(workspaces).values({ name }).$returningId();
    await tx.insert(workspaceMembers).values({ workspaceId: id, userId: session.user.id, role: "owner" });
    return id;
  });
  await switchWorkspace(session, id);
  return { id, name, role: "owner" };
}

/** Makes `workspaceId` the session's current workspace. 404 unless the user is a member. */
export async function switchWorkspace(session: Session, workspaceId: string) {
  const [m] = await db()
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, session.user.id)));
  if (!m) throw notFound("Workspace not found");
  await db().update(sessions).set({ workspaceId }).where(eq(sessions.tokenHash, session.tokenHash));
}

export async function renameWorkspace(auth: Auth, name: string) {
  requireOwner(auth);
  await db().update(workspaces).set({ name }).where(eq(workspaces.id, auth.workspaceId));
}

export function requireOwner(auth: Auth) {
  if (auth.role !== "owner") throw forbidden("Only a workspace owner can do this");
}

export async function listMembers(workspaceId: string): Promise<Member[]> {
  return db()
    .select({ userId: users.id, email: users.email, name: users.name, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(users, eq(users.id, workspaceMembers.userId))
    .where(eq(workspaceMembers.workspaceId, workspaceId))
    .orderBy(asc(users.id));
}

/** Adds an existing account to the current workspace by email. Owners only. */
export async function addMember(auth: Auth, email: string, role: Role): Promise<Member> {
  requireOwner(auth);
  const [user] = await db().select().from(users).where(eq(users.email, normalizeEmail(email)));
  if (!user) throw notFound("No account uses that email. Ask them to sign up first.");
  const [existing] = await db()
    .select()
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, auth.workspaceId), eq(workspaceMembers.userId, user.id)));
  if (existing) throw conflict(`${user.email} is already a member`);
  await db().insert(workspaceMembers).values({ workspaceId: auth.workspaceId, userId: user.id, role });
  return { userId: user.id, email: user.email, name: user.name, role };
}

async function ownerCount(workspaceId: string): Promise<number> {
  const [{ n }] = await db()
    .select({ n: count() })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, "owner")));
  return Number(n);
}

/** Changes a member's role. Owners only; the last owner can't be demoted. */
export async function setMemberRole(auth: Auth, userId: string, role: Role) {
  requireOwner(auth);
  const member = (await listMembers(auth.workspaceId)).find((m) => m.userId === userId);
  if (!member) throw notFound("Member not found");
  if (member.role === "owner" && role !== "owner" && (await ownerCount(auth.workspaceId)) <= 1) {
    throw badRequest("A workspace needs at least one owner");
  }
  await db()
    .update(workspaceMembers)
    .set({ role })
    .where(and(eq(workspaceMembers.workspaceId, auth.workspaceId), eq(workspaceMembers.userId, userId)));
}

/** Removes a member. Owners can remove anyone; anyone can remove themselves (leave). The last owner can't leave. */
export async function removeMember(auth: Auth, userId: string) {
  if (userId !== auth.user.id) requireOwner(auth);
  const member = (await listMembers(auth.workspaceId)).find((m) => m.userId === userId);
  if (!member) throw notFound("Member not found");
  if (member.role === "owner" && (await ownerCount(auth.workspaceId)) <= 1) {
    throw badRequest("A workspace needs at least one owner");
  }
  await db()
    .delete(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, auth.workspaceId), eq(workspaceMembers.userId, userId)));
}
