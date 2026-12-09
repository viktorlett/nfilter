import { users, workspaceMembers, workspaces } from "@/db/schema";
import { createSession, SESSION_COOKIE } from "@/lib/auth";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/passwords";

export const TEST_PASSWORD = "correct horse battery";
// scrypt is slow on purpose; hash the shared test password once per file.
let hash: Promise<string> | undefined;

export interface TestUser {
  userId: number;
  workspaceId: number;
  email: string;
  /** Cookie header value that signs requests in as this user. */
  cookie: string;
}

/**
 * Creates an account with its own workspace (owner) and a session, without going through the API.
 * Every user's password is TEST_PASSWORD.
 */
export async function createUser(emailInput: string, opts: { name?: string; workspaceName?: string } = {}): Promise<TestUser> {
  const email = emailInput.toLowerCase(); // as signUp stores it
  const passwordHash = await (hash ??= hashPassword(TEST_PASSWORD));
  const name = opts.name ?? email.split("@")[0];
  const [{ id: userId }] = await db().insert(users).values({ email, name, passwordHash }).$returningId();
  const [{ id: workspaceId }] = await db()
    .insert(workspaces)
    .values({ name: opts.workspaceName ?? `${name}'s workspace` })
    .$returningId();
  await db().insert(workspaceMembers).values({ workspaceId, userId, role: "owner" });
  const token = await createSession(userId, workspaceId);
  return { userId, workspaceId, email, cookie: `${SESSION_COOKIE}=${token}` };
}

/** Signs an existing user in again (a second session), optionally starting in a given workspace. */
export async function sessionFor(userId: number, workspaceId: number | null = null): Promise<string> {
  return `${SESSION_COOKIE}=${await createSession(userId, workspaceId)}`;
}

let current: TestUser | undefined;

/** The user every API test runs as unless it passes `cookie` to call(). Set before each test in tests/setup/api.ts. */
export function testUser(): TestUser {
  if (!current) throw new Error("No test user: API tests create one in tests/setup/api.ts");
  return current;
}

export function setTestUser(u: TestUser | undefined) {
  current = u;
}
