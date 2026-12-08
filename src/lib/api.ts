import "server-only";
import { connection } from "next/server";
import { ZodError, type ZodType } from "zod";
import { HttpError, badRequest } from "./errors";

type Ctx = { params: Promise<Record<string, string>> };

/** Wraps a route handler: marks it dynamic, maps thrown errors to JSON responses. */
export function handler(fn: (req: Request, params: Record<string, string>) => Promise<Response>) {
  return async (req: Request, ctx: Ctx) => {
    await connection();
    try {
      return await fn(req, ctx?.params ? await ctx.params : {});
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message, details: e.details }, { status: e.status });
      if (e instanceof ZodError) {
        const first = e.issues[0];
        return Response.json(
          { error: first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid input", details: e.issues },
          { status: 400 },
        );
      }
      console.error(e);
      return Response.json({ error: (e as Error).message || "Server error" }, { status: 500 });
    }
  };
}

export async function body<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("Body must be JSON");
  }
  return schema.parse(raw);
}

export function intParam(v: string | undefined | null, name = "id"): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${name}`);
  return n;
}
