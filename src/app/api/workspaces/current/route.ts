import { body, handler } from "@/lib/api";
import { workspaceInput } from "@/lib/schemas";
import { renameWorkspace } from "@/lib/workspaces";

/** Renames the current workspace. Owners only. */
export const PATCH = handler(async (req, _p, auth) => {
  const { name } = await body(req, workspaceInput);
  await renameWorkspace(auth, name);
  return Response.json({ id: auth.workspaceId, name });
});
