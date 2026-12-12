import { body, publicHandler } from "@/lib/api";
import { createSession, logIn, normalizeEmail, sessionCookie } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { clearFailures, isLocked, recordFailure } from "@/lib/login-limit";
import { logInInput } from "@/lib/schemas";

/** Signs in with email and password and sets the session cookie. */
export const POST = publicHandler(async (req) => {
  const { email, password } = await body(req, logInInput);
  const key = normalizeEmail(email);
  if (isLocked(key)) throw new HttpError(429, "Too many failed attempts. Try again in 15 minutes.");
  let userId: string;
  try {
    userId = await logIn(email, password);
  } catch (e) {
    recordFailure(key);
    throw e;
  }
  clearFailures(key);
  const token = await createSession(userId);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(token) } });
});
