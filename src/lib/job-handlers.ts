import "server-only";
import { runActionJob } from "./actions/runner";
import { buildColumnIndex } from "./indexing";
import { registerJob } from "./jobs";

registerJob("index.build", async (p) => buildColumnIndex(Number(p.columnId)));
registerJob("action.run", async (p, job) => runActionJob(Number(p.runId), job));
