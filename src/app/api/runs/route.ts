import { handler } from "@/lib/api";
import { listRuns } from "@/lib/actions/runner";

export const GET = handler(async (req) => {
  const sp = new URL(req.url).searchParams;
  return Response.json(
    await listRuns({
      databaseId: Number(sp.get("databaseId")) || undefined,
      viewId: Number(sp.get("viewId")) || undefined,
    }),
  );
});
