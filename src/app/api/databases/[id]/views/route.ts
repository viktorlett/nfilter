import { assertDatabase, assertView } from "@/lib/access";
import { body, handler, idParam } from "@/lib/api";
import { createView, listViews } from "@/lib/repo";
import { newViewInput } from "@/lib/schemas";

export const GET = handler(async (_req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  return Response.json(await listViews(idParam(p.id)));
});

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, idParam(p.id));
  const input = await body(req, newViewInput);
  if (input.fromViewId !== undefined) await assertView(auth, input.fromViewId);
  const view = await createView(idParam(p.id), input);
  return Response.json(view, { status: 201 });
});
