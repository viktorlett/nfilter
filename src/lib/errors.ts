export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = "Not found") => new HttpError(404, what);
export const badRequest = (message: string, details?: unknown) => new HttpError(400, message, details);
export const unauthorized = (message = "Sign in to continue") => new HttpError(401, message);
export const forbidden = (message = "You don't have access to this") => new HttpError(403, message);
export const conflict = (message: string) => new HttpError(409, message);

/**
 * A plain message for a server error. A table or column the code expects but the database lacks means
 * migrations haven't been applied, so say that instead of showing the failed SQL.
 */
export function serverErrorMessage(e: unknown): string {
  for (let err = e as { code?: string; sqlMessage?: string; message?: string; cause?: unknown } | undefined, i = 0; err && i < 5; err = err.cause as typeof err, i++) {
    if (err.code === "ER_NO_SUCH_TABLE" || err.code === "ER_BAD_FIELD_ERROR") {
      return `The database is not up to date (${err.sqlMessage ?? err.code}). Run "npm run db:migrate", then restart the server.`;
    }
  }
  return (e as Error)?.message || "Server error";
}
