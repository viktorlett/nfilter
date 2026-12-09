import { body, sessionHandler } from "@/lib/api";
import { switchWorkspaceInput } from "@/lib/schemas";
import { switchWorkspace } from "@/lib/workspaces";

/** Switches the session to another workspace the user belongs to. */
export const POST = sessionHandler(async (req, _p, session) => {
  const { workspaceId } = await body(req, switchWorkspaceInput);
  await switchWorkspace(session, workspaceId);
  return Response.json({ workspaceId });
});
