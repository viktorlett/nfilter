import "server-only";
// Accounts and login sessions (stage 4). Sessions are opaque random tokens in an httpOnly cookie; the
// database keeps only their SHA-256, so a leaked database dump can't be used to log in.
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { sessions, users, workspaceMembers, workspaces } from "@/db/schema";
import { db } from "./db";
import { conflict, unauthorized } from "./errors";
import { dummyHash, hashPassword, verifyPassword } from "./passwords";

export const SESSION_COOKIE = "nf_session";
export const SESSION_DAYS = 30;

export type Role = "owner" | "member";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

/** Who is calling, from the session cookie. workspaceId is null only for a user who belongs to no workspace. */
export interface Session {
  user: SessionUser;
  tokenHash: string;
  workspaceId: string | null;
  role: Role | null;
}

/** A session that is working in a workspace. Every data route gets one of these. */
export interface Auth extends Session {
  workspaceId: string;
  role: Role;
}

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Creates an account. The very first account takes over workspaces that have no members (data that
 * existed before accounts did, see drizzle/0003_*.sql); everyone else gets a new workspace of their own.
 * Returns the user and the workspace to start in.
 */
export async function signUp(input: { email: string; name: string; password: string }): Promise<{ userId: string; workspaceId: string }> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  return db().transaction(async (tx) => {
    const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (existing) throw conflict("An account with this email already exists");
    const [{ n }] = await tx.select({ n: count() }).from(users);
    const [{ id: userId }] = await tx.insert(users).values({ email, name: input.name.trim(), passwordHash }).$returningId();

    let workspaceId: string | undefined;
    if (Number(n) === 0) {
      const orphans = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .leftJoin(workspaceMembers, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(isNull(workspaceMembers.userId));
      for (const w of orphans) await tx.insert(workspaceMembers).values({ workspaceId: w.id, userId, role: "owner" });
      workspaceId = orphans[0]?.id;
    }
    if (!workspaceId) {
      [{ id: workspaceId }] = await tx.insert(workspaces).values({ name: `${input.name.trim()}'s workspace` }).$returningId();
      await tx.insert(workspaceMembers).values({ workspaceId, userId, role: "owner" });
    }
    return { userId, workspaceId };
  });
}

/** Checks email and password. Throws 401 with one message for both a wrong email and a wrong password. */
export async function logIn(emailInput: string, password: string): Promise<string> {
  const [user] = await db().select().from(users).where(eq(users.email, normalizeEmail(emailInput)));
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !ok) throw unauthorized("Wrong email or password");
  return user.id;
}

/** Starts a session and returns the token to put in the cookie. */
export async function createSession(userId: string, workspaceId: string | null = null): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db()
    .insert(sessions)
    .values({
      tokenHash: hashToken(token),
      userId,
      workspaceId,
      expiresAt: sql`DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ${SESSION_DAYS} DAY)`,
    });
  return token;
}

export async function deleteSession(tokenHash: string) {
  await db().delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

/** Reads one cookie from a Cookie header. */
export function readCookie(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

const secureFlag = () => (process.env.NODE_ENV === "production" ? "; Secure" : "");

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secureFlag()}`;
}

export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureFlag()}`;
}

/**
 * Resolves the session from the request's cookie, or null when there is none or it expired. The
 * workspace is the session's chosen one if the user is still a member of it, otherwise their first.
 */
export async function getSession(req: Request): Promise<Session | null> {
  const token = readCookie(req.headers.get("cookie"), SESSION_COOKIE);
  if (!token || token.length > 200) return null;
  const tokenHash = hashToken(token);
  const [row] = await db()
    .select({ user: { id: users.id, email: users.email, name: users.name }, workspaceId: sessions.workspaceId })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, sql`CURRENT_TIMESTAMP`)));
  if (!row) return null;
  const memberships = await db()
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, row.user.id))
    .orderBy(workspaceMembers.workspaceId);
  const current = memberships.find((m) => m.workspaceId === row.workspaceId) ?? memberships[0];
  return { user: row.user, tokenHash, workspaceId: current?.workspaceId ?? null, role: current?.role ?? null };
}

/** Deletes expired sessions. Run by the worker. */
export async function purgeExpiredSessions(): Promise<number> {
  const [res] = await db().delete(sessions).where(sql`${sessions.expiresAt} <= CURRENT_TIMESTAMP`);
  return res.affectedRows;
}
