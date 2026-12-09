import { assertRun } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { deleteDraft, getRun, listRunMessages, updateDraft } from "@/lib/actions/runner";
import { actionInput } from "@/lib/schemas";

export const GET = handler(async (req, p, auth) => {
  const id = intParam(p.runId, "run id");
  await assertRun(auth, id);
  const page = Number(new URL(req.url).searchParams.get("page")) || 1;
  const [run, messages] = await Promise.all([getRun(id), listRunMessages(id, page)]);
  return Response.json({ run, messages });
});

/** Changes a saved action that hasn't been sent (409 once it has). */
export const PATCH = handler(async (req, p, auth) => {
  const id = intParam(p.runId, "run id");
  await assertRun(auth, id);
  return Response.json(await updateDraft(id, await body(req, actionInput), { workspaceId: auth.workspaceId, userId: auth.user.id }));
});

/** Deletes a saved action that hasn't been sent (409 once it has). */
export const DELETE = handler(async (_req, p, auth) => {
  const id = intParam(p.runId, "run id");
  await assertRun(auth, id);
  await deleteDraft(id);
  return new Response(null, { status: 204 });
});
