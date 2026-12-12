import { handler, idParam } from "@/lib/api";
import { listRuns } from "@/lib/actions/runner";

/** The current workspace's runs, newest first. ?databaseId= and ?viewId= narrow it; ?status=draft lists saved actions. */
export const GET = handler(async (req, _p, auth) => {
  const sp = new URL(req.url).searchParams;
  return Response.json(
    await listRuns({
      workspaceId: auth.workspaceId,
      databaseId: sp.get("databaseId") ? idParam(sp.get("databaseId"), "database id") : undefined,
      viewId: sp.get("viewId") ? idParam(sp.get("viewId"), "view id") : undefined,
      status: sp.get("status") === "draft" ? "draft" : undefined,
    }),
  );
});
