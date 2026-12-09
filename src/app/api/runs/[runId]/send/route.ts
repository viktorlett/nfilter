import { assertRun } from "@/lib/access";
import { handler, intParam } from "@/lib/api";
import { sendDraft } from "@/lib/actions/runner";

/** Sends a saved action to the rows its view matches now. A second send answers 409. */
export const POST = handler(async (_req, p, auth) => {
  const id = intParam(p.runId, "run id");
  await assertRun(auth, id);
  return Response.json(await sendDraft(id, { workspaceId: auth.workspaceId, userId: auth.user.id }));
});
