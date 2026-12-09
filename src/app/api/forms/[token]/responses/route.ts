import { publicHandler } from "@/lib/api";
import { badRequest, HttpError } from "@/lib/errors";
import { responseInput } from "@/lib/schemas";
import { submitResponse } from "@/lib/view-forms";

const MAX_BYTES = 64 * 1024;
const PER_MINUTE = 120;
const recent = new Map<string, number[]>();

/** A simple per-token limit (per server process) so a leaked token can't flood the database. */
function rateLimit(token: string) {
  const now = Date.now();
  const hits = (recent.get(token) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= PER_MINUTE) throw new HttpError(429, "Too many responses, try again in a minute");
  hits.push(now);
  recent.set(token, hits);
  if (recent.size > 10_000) recent.clear();
}

/**
 * Webhook for one form response, for a Google Apps Script or a Power Automate flow:
 * POST /api/forms/<token>/responses  { "identifier": "an@example.com", "answers": { "Question title": "answer" } }
 * The token (shown once when the form is linked) is the only credential; it writes only that form's view.
 */
export const POST = publicHandler(async (req, p) => {
  const token = p.token ?? "";
  rateLimit(token);
  const text = await req.text();
  if (text.length > MAX_BYTES) throw badRequest("Body is larger than 64 KB");
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw badRequest("Body must be JSON");
  }
  const result = await submitResponse(token, responseInput.parse(raw));
  return Response.json({ ok: true, ...result });
});
