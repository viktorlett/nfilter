import { testUser } from "./auth";

type RouteHandler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

export interface CallOptions {
  method?: string;
  /** Path + query, e.g. "/api/databases/1/export?viewId=2". Only the query string matters to handlers. */
  url?: string;
  params?: Record<string, string | number>;
  json?: unknown;
  body?: BodyInit;
  /** Cookie header. Defaults to the test user's session; pass null to call signed out. */
  cookie?: string | null;
  /** Extra request headers (e.g. Origin). */
  headers?: Record<string, string>;
}

export interface CallResult<T = any> {
  status: number;
  data: T;
  text: string;
  headers: Headers;
}

/** Invokes a Next.js route handler directly, the way the framework would. */
export async function call<T = any>(handler: RouteHandler, opts: CallOptions = {}): Promise<CallResult<T>> {
  const { method = "GET", url = "/", params = {}, json, body } = opts;
  const cookie = opts.cookie === undefined ? testUser().cookie : opts.cookie;
  const headers: Record<string, string> = { ...opts.headers };
  if (json !== undefined) headers["content-type"] = "application/json";
  if (cookie) headers.cookie = cookie;
  const req = new Request(new URL(url, "http://test.local"), {
    method,
    headers,
    body: json !== undefined ? JSON.stringify(json) : body,
  });
  const stringParams = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await handler(req, { params: Promise.resolve(stringParams) });
  // Keep a leading BOM (Response.text() strips it) so CSV exports can be checked byte for byte.
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
  let data: unknown = text;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {}
  return { status: res.status, data: data as T, text, headers: res.headers };
}

export function csvForm(csv: string, name = "upload.csv"): FormData {
  const form = new FormData();
  form.append("file", new Blob([csv], { type: "text/csv" }), name);
  return form;
}

// Filter-building shorthands.
export const cond = (columnKey: string, operator: string, value?: string | string[]) => ({
  type: "condition" as const,
  columnKey,
  operator,
  value,
});
export const and = (...children: object[]) => ({ type: "group" as const, conjunction: "and" as const, children });
export const or = (...children: object[]) => ({ type: "group" as const, conjunction: "or" as const, children });
