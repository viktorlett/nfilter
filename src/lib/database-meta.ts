// Name and description rules for a database, shared by the API schema and the inline editor.

export const DATABASE_NAME_MAX = 191;
export const DATABASE_DESCRIPTION_MAX = 5000;

export type DatabaseMeta = { name: string; description: string | null };

/** Why an edit was refused: `error` is the English message (API), `code` + `max` let the UI translate it. */
export type DatabaseMetaError = { ok: false; error: string; code: "nameRequired" | "nameTooLong" | "descriptionTooLong"; max?: number };

/**
 * Trims and checks an edited name and description. A blank description is stored as null.
 * Returns the cleaned values, or why they were refused.
 */
export function cleanDatabaseMeta(name: string, description: string | null | undefined): { ok: true; value: DatabaseMeta } | DatabaseMetaError {
  const n = name.trim();
  if (!n) return { ok: false, code: "nameRequired", error: "Name is required" };
  if (n.length > DATABASE_NAME_MAX) return { ok: false, code: "nameTooLong", max: DATABASE_NAME_MAX, error: `Name can be at most ${DATABASE_NAME_MAX} characters` };
  const d = (description ?? "").trim();
  if (d.length > DATABASE_DESCRIPTION_MAX) {
    return {
      ok: false,
      code: "descriptionTooLong",
      max: DATABASE_DESCRIPTION_MAX,
      error: `Description can be at most ${DATABASE_DESCRIPTION_MAX} characters`,
    };
  }
  return { ok: true, value: { name: n, description: d || null } };
}

/** The fields that changed, for a PATCH body. Empty when nothing changed. */
export function changedMeta(before: DatabaseMeta, after: DatabaseMeta): Partial<DatabaseMeta> {
  const out: Partial<DatabaseMeta> = {};
  if (after.name !== before.name) out.name = after.name;
  if ((after.description ?? null) !== (before.description ?? null)) out.description = after.description;
  return out;
}
