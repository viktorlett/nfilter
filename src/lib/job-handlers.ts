import "server-only";
import { runActionJob } from "./actions/runner";
import { buildColumnIndex } from "./indexing";
import { registerJob } from "./jobs";
import { requireUuid } from "./uuid";

// Payload ids are UUID strings; a payload without a valid one fails the job instead of querying with it.
registerJob("index.build", async (p) => buildColumnIndex(requireUuid(p.columnId, "columnId")));
registerJob("action.run", async (p, job) => runActionJob(requireUuid(p.runId, "runId"), job));
