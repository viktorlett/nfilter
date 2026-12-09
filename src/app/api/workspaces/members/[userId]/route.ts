import { body, handler, intParam } from "@/lib/api";
import { memberRoleInput } from "@/lib/schemas";
import { removeMember, setMemberRole } from "@/lib/workspaces";

/** Changes a member's role. Owners only. */
export const PATCH = handler(async (req, p, auth) => {
  const { role } = await body(req, memberRoleInput);
  await setMemberRole(auth, intParam(p.userId, "user id"), role);
  return Response.json({ ok: true });
});

/** Removes a member (owners), or leaves the workspace (your own user id). */
export const DELETE = handler(async (_req, p, auth) => {
  await removeMember(auth, intParam(p.userId, "user id"));
  return new Response(null, { status: 204 });
});
