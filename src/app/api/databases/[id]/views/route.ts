import { assertDatabase, assertView } from "@/lib/access";
import { body, handler, intParam } from "@/lib/api";
import { createView, listViews } from "@/lib/repo";
import { newViewInput } from "@/lib/schemas";

export const GET = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  return Response.json(await listViews(intParam(p.id)));
});

export const POST = handler(async (req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const input = await body(req, newViewInput);
  if (input.fromViewId !== undefined) await assertView(auth, input.fromViewId);
  const view = await createView(intParam(p.id), input);
  return Response.json(view, { status: 201 });
});
