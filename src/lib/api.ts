import "server-only";
import { connection } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getSession, type Auth, type Session } from "./auth";
import { normalizeUuid } from "./uuid";
import { HttpError, badRequest, forbidden, serverErrorMessage, unauthorized } from "./errors";

type Ctx = { params: Promise<Record<string, string>> };
type Params = Record<string, string>;

function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return Response.json({ error: e.message, details: e.details }, { status: e.status });
  if (e instanceof ZodError) {
    const first = e.issues[0];
    return Response.json(
      { error: first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid input", details: e.issues },
      { status: 400 },
    );
  }
  console.error(e);
  return Response.json({ error: serverErrorMessage(e) }, { status: 500 });
}

/**
 * Rejects cross-site writes. The session cookie is SameSite=Lax, which already keeps it off cross-site
 * POSTs in browsers; this also refuses any write whose Origin is another host.
 */
function checkSameOrigin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  if (req.headers.get("sec-fetch-site") === "cross-site") throw forbidden("Cross-site request refused");
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {}
  if (!host || originHost !== host) throw forbidden("Cross-site request refused");
}

function wrap(fn: (req: Request, params: Params) => Promise<Response>) {
  return async (req: Request, ctx: Ctx) => {
    await connection();
    try {
      checkSameOrigin(req);
      return await fn(req, ctx?.params ? await ctx.params : {});
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** For routes anyone may call (sign up, log in). */
export function publicHandler(fn: (req: Request, params: Params) => Promise<Response>) {
  return wrap(fn);
}

/** For routes that need a signed-in user but not a workspace (profile, workspace list, log out). */
export function sessionHandler(fn: (req: Request, params: Params, session: Session) => Promise<Response>) {
  return wrap(async (req, params) => {
    const session = await getSession(req);
    if (!session) throw unauthorized();
    return fn(req, params, session);
  });
}

/**
 * The default wrapper for data routes: marks the route dynamic, requires a signed-in user working in a
 * workspace, and maps thrown errors to JSON responses. The handler must scope what it reads and writes
 * to auth.workspaceId (src/lib/access.ts).
 */
export function handler(fn: (req: Request, params: Params, auth: Auth) => Promise<Response>) {
  return wrap(async (req, params) => {
    const session = await getSession(req);
    if (!session) throw unauthorized();
    if (session.workspaceId === null || session.role === null) throw forbidden("You are not a member of any workspace");
    return fn(req, params, session as Auth);
  });
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("Body must be JSON");
  }
  return schema.parse(raw);
}

/**
 * An id from the URL or query string: a UUID, returned lowercased. Anything else is a 400 before any query runs.
 * Ids of other workspaces are still answered with 404 by src/lib/access.ts.
 */
export function idParam(v: string | undefined | null, name = "id"): string {
  const id = normalizeUuid(v);
  if (!id) throw badRequest(`Invalid ${name}`);
  return id;
}
