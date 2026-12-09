import { body, handler } from "@/lib/api";
import { memberInput } from "@/lib/schemas";
import { addMember, listMembers } from "@/lib/workspaces";

/** Members of the current workspace. */
export const GET = handler(async (_req, _p, auth) => Response.json(await listMembers(auth.workspaceId)));

/** Adds an existing account by email. Owners only. */
export const POST = handler(async (req, _p, auth) => {
  const { email, role } = await body(req, memberInput);
  return Response.json(await addMember(auth, email, role), { status: 201 });
});
