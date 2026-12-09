import { sessionHandler } from "@/lib/api";
import { listWorkspaces } from "@/lib/workspaces";

/** The signed-in user, their current workspace and every workspace they belong to. 401 when signed out. */
export const GET = sessionHandler(async (_req, _p, session) => {
  const workspaces = await listWorkspaces(session.user.id);
  return Response.json({
    user: session.user,
    workspace: workspaces.find((w) => w.id === session.workspaceId) ?? null,
    workspaces,
  });
});
