import { body, handler, intParam } from "@/lib/api";
import { listRuns, runViewAction } from "@/lib/actions/runner";
import { actionInput } from "@/lib/schemas";

/** Run history for this view. */
export const GET = handler(async (_req, p) => Response.json(await listRuns({ viewId: intParam(p.viewId, "view id") })));

/** Runs an email / SMS / WhatsApp action against every row in the view. */
export const POST = handler(async (req, p) => {
  const run = await runViewAction(intParam(p.viewId, "view id"), await body(req, actionInput));
  return Response.json(run, { status: 201 });
});
