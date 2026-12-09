import { assertDatabase } from "@/lib/access";
import { handler, intParam } from "@/lib/api";
import { templateCsv } from "@/lib/csv";
import { getDatabase } from "@/lib/repo";
import { fileName } from "@/lib/http";

export const GET = handler(async (_req, p, auth) => {
  await assertDatabase(auth, intParam(p.id));
  const db = await getDatabase(intParam(p.id));
  return new Response(templateCsv(db.columns), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; ${fileName(`${db.name}-template.csv`)}`,
    },
  });
});
