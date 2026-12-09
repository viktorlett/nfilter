import { assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { listRuns, saveDraft, startViewAction } from "@/lib/actions/runner";
import { actionInput } from "@/lib/schemas";

/** Run history for this view; ?status=draft lists its saved actions instead. */
export const GET = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  const draft = new URL(req.url).searchParams.get("status") === "draft";
  return Response.json(await listRuns({ workspaceId: auth.workspaceId, viewId, status: draft ? "draft" : undefined }));
});

/**
 * Starts an email / SMS / WhatsApp action for every row in the view; large runs continue in the background.
 * With ?save=1 the action is only saved, to be sent later with POST /api/runs/:runId/send.
 */
export const POST = handler(async (req, p, auth) => {
  const viewId = intParam(p.viewId, "view id");
  await assertView(auth, viewId);
  const input = await body(req, actionInput);
  const actor = { workspaceId: auth.workspaceId, userId: auth.user.id };
  const save = new URL(req.url).searchParams.get("save") === "1";
  const run = save ? await saveDraft(viewId, input, actor) : await startViewAction(viewId, input, actor);
  return Response.json(run, { status: 201 });
});
