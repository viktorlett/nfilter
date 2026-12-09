import { body, sessionHandler } from "@/lib/api";
import { workspaceInput } from "@/lib/schemas";
import { createWorkspace, listWorkspaces } from "@/lib/workspaces";

export const GET = sessionHandler(async (_req, _p, session) => Response.json(await listWorkspaces(session.user.id)));

/** Creates a workspace owned by the caller and switches to it. */
export const POST = sessionHandler(async (req, _p, session) => {
  const { name } = await body(req, workspaceInput);
  return Response.json(await createWorkspace(session, name), { status: 201 });
});
