import { body, publicHandler } from "@/lib/api";
import { createSession, sessionCookie, signUp } from "@/lib/auth";
import { signUpInput } from "@/lib/schemas";

/** Creates an account and signs it in. 409 when the email is taken. */
export const POST = publicHandler(async (req) => {
  const input = await body(req, signUpInput);
  const { userId, workspaceId } = await signUp(input);
  const token = await createSession(userId, workspaceId);
  return Response.json(
    { user: { id: userId, email: input.email, name: input.name }, workspaceId },
    { status: 201, headers: { "Set-Cookie": sessionCookie(token) } },
  );
});
