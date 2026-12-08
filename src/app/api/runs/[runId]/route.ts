import { handler, intParam } from "@/lib/api";
import { getRun, listRunMessages } from "@/lib/actions/runner";

export const GET = handler(async (req, p) => {
  const id = intParam(p.runId, "run id");
  const page = Number(new URL(req.url).searchParams.get("page")) || 1;
  const [run, messages] = await Promise.all([getRun(id), listRunMessages(id, page)]);
  return Response.json({ run, messages });
});
