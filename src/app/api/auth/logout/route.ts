import { publicHandler } from "@/lib/api";
import { clearedSessionCookie, deleteSession, getSession } from "@/lib/auth";

/** Ends the session (if any) and clears the cookie. */
export const POST = publicHandler(async (req) => {
  const session = await getSession(req);
  if (session) await deleteSession(session.tokenHash);
  return new Response(null, { status: 204, headers: { "Set-Cookie": clearedSessionCookie() } });
});
