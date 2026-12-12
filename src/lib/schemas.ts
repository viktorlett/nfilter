import { z } from "zod";
import { isUuid } from "./uuid";
import { DATABASE_DESCRIPTION_MAX, DATABASE_NAME_MAX } from "./database-meta";
import { CHANNELS, COLUMN_TYPES, FORM_PROVIDERS, MAX_ROW_LIMIT, type FilterGroup, type FilterNode } from "./types";

/** An id in a request body: a UUID, lowercased (src/lib/uuid.ts). */
export const idSchema = z
  .string({ error: "Must be an id" })
  .trim()
  .refine(isUuid, "Must be a valid id")
  .transform((v) => v.toLowerCase());

export const columnInput = z
  .object({
    name: z.string().trim().min(1, "Column name is required").max(191),
    type: z.enum(COLUMN_TYPES),
    required: z.boolean().default(false),
    options: z.array(z.string().trim().min(1)).default([]),
  })
  .refine((c) => c.type !== "select" || c.options.length > 0, {
    message: "Select columns need at least one option",
    path: ["options"],
  });
export type ColumnInput = z.infer<typeof columnInput>;

export const createDatabaseInput = z.object({
  name: z.string().trim().min(1, "Name is required").max(191),
  description: z.string().trim().max(5000).optional().nullable(),
  /** May be empty: columns can be added later, or made from a CSV's header row on the first import. */
  columns: z.array(columnInput).max(100).default([]),
});

export const updateDatabaseInput = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(DATABASE_NAME_MAX, `Name can be at most ${DATABASE_NAME_MAX} characters`)
    .optional(),
  // A blank description clears it, like null.
  description: z
    .string()
    .trim()
    .max(DATABASE_DESCRIPTION_MAX, `Description can be at most ${DATABASE_DESCRIPTION_MAX} characters`)
    .transform((d) => d || null)
    .optional()
    .nullable(),
});

export const updateColumnInput = z.object({
  name: z.string().trim().min(1).max(191).optional(),
  required: z.boolean().optional(),
  options: z.array(z.string().trim().min(1)).optional(),
  position: z.number().int().optional(),
  /** A new type: every existing value is read again as that type (src/lib/column-retype.ts). */
  type: z.enum(COLUMN_TYPES).optional(),
  /** With a type change: refuse when values don't fit (default), or empty those cells. */
  invalidValues: z.enum(["refuse", "clear"]).optional(),
});

const operator = z.enum([
  "contains",
  "not_contains",
  "equals",
  "not_equals",
  "starts_with",
  "ends_with",
  "gt",
  "gte",
  "lt",
  "lte",
  "before",
  "after",
  "on_or_before",
  "on_or_after",
  "is_true",
  "is_false",
  "is_any_of",
  "is_none_of",
  "is_empty",
  "is_not_empty",
]);

const filterCondition = z.object({
  type: z.literal("condition"),
  columnKey: z.string(),
  operator,
  value: z.union([z.string(), z.array(z.string())]).optional(),
});

export const filterGroup: z.ZodType<FilterGroup> = z.lazy(() =>
  z.object({
    type: z.literal("group"),
    conjunction: z.enum(["and", "or"]),
    children: z.array(z.union([filterCondition, filterGroup]) as z.ZodType<FilterNode>).max(50),
  }),
);

export const sortRules = z
  .array(z.object({ columnKey: z.string(), direction: z.enum(["asc", "desc"]) }))
  .max(10)
  .default([]);

const rowLimit = z
  .number({ error: "Row limit must be a whole number" })
  .int("Row limit must be a whole number")
  .min(1, "Row limit must be at least 1")
  .max(MAX_ROW_LIMIT, `Row limit can be at most ${MAX_ROW_LIMIT.toLocaleString("en")}`)
  .nullable();

export const queryInput = z.object({
  filter: filterGroup.optional(),
  sorts: sortRules,
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(500).default(50),
  /** false skips counting, for page changes where the total is already known */
  includeTotal: z.boolean().default(true),
  /** true returns just the count, so the grid can show rows before the count is ready */
  countOnly: z.boolean().default(false),
  /** read the rows for a saved view of this database: its own columns can be used and come back in `viewData` */
  viewId: idSchema.optional(),
  /** only the first N rows of the filter in sort order (a view's row limit, saved or being edited) */
  limit: rowLimit.optional(),
});


export const viewInput = z.object({
  name: z.string().trim().min(1, "View name is required").max(191),
  filter: filterGroup,
  sorts: sortRules,
  /** Keep only the first N rows of the filter, in sort order; null for every row. */
  rowLimit: rowLimit.optional(),
});

/** A new view; with fromViewId it is the next step of that view (`filter` is then only this step's conditions). */
export const newViewInput = viewInput.extend({
  fromViewId: idSchema.optional(),
  carryColumns: z.boolean().optional(),
  copyValues: z.boolean().optional(),
});

export const updateViewInput = viewInput.partial().extend({
  // The step a view was made from is fixed.
  parentViewId: z.undefined({ error: "A view's earlier step can't be changed" }).optional(),
});

export const recordInput = z.object({ data: z.record(z.string(), z.unknown()) });

const cellInput = z.object({
  recordId: idSchema,
  columnKey: z.string().min(1),
  value: z.unknown(),
});
export type CellInput = z.infer<typeof cellInput>;

/** Values for a view's own columns. */
export const cellsInput = z.object({ cells: z.array(cellInput).min(1, "No cells to save").max(500) });

export const actionInput = z.object({
  channel: z.enum(CHANNELS),
  recipientKey: z.string().min(1, "Pick a recipient column"),
  subject: z.string().max(500).optional(),
  body: z.string().trim().min(1, "Message is required").max(20000),
  dedupe: z.boolean().default(true),
  /** The action's name; defaults to the template's name or "<Channel> to <view>". */
  name: z.string().trim().max(191).optional(),
  /** The template the message was taken from. */
  templateId: idSchema.optional().nullable(),
});

// ---------- forms and templates ----------

export const formInput = z.object({
  name: z.string().trim().min(1, "Form name is required").max(191),
  provider: z.enum(FORM_PROVIDERS),
  formUrl: z.string().trim().min(1, "Form link is required").max(2000),
  identifierKey: z.string().min(1, "Pick the column that identifies a row"),
  /** Google Forms entry id -> column key */
  prefill: z.record(z.string(), z.string()).default({}),
});
export const updateFormInput = formInput.partial();

/** One response pushed to the form webhook. Checkbox answers (lists) are joined with ", ". */
export const responseInput = z.object({
  identifier: z.union([z.string(), z.number()]).transform(String).pipe(z.string().trim().min(1, "identifier is required").max(500)),
  answers: z
    .record(
      z.string().max(500),
      z.union([z.string().max(10000), z.number(), z.boolean(), z.null(), z.array(z.string().max(1000)).max(100).transform((a) => a.join(", "))]),
    )
    .refine((a) => Object.keys(a).length <= 100, "At most 100 answers"),
});

export const templateInput = z
  .object({
    name: z.string().trim().min(1, "Template name is required").max(191),
    channel: z.enum(CHANNELS).default("email"),
    subject: z.string().trim().max(500).optional().nullable(),
    body: z.string().trim().min(1, "Message is required").max(20000),
    /** null or missing: for the whole workspace; set: only for this view */
    viewId: idSchema.optional().nullable(),
    /** A form of that view for {{form_link}} */
    formId: idSchema.optional().nullable(),
  })
  .refine((t) => t.channel !== "email" || !!t.subject?.trim(), { message: "Email subject is required", path: ["subject"] });
export const updateTemplateInput = z.object({
  name: z.string().trim().min(1).max(191).optional(),
  subject: z.string().trim().max(500).optional().nullable(),
  body: z.string().trim().min(1).max(20000).optional(),
  formId: idSchema.optional().nullable(),
});

// ---------- accounts and workspaces ----------

const email = z.string().trim().toLowerCase().max(191).email("Enter a valid email");
const password = z.string().min(8, "Password must be at least 8 characters").max(200);

export const signUpInput = z.object({
  email,
  name: z.string().trim().min(1, "Name is required").max(191),
  password,
});

export const logInInput = z.object({ email: z.string().trim().max(191), password: z.string().max(200) });

export const switchWorkspaceInput = z.object({ workspaceId: idSchema });

export const workspaceInput = z.object({ name: z.string().trim().min(1, "Workspace name is required").max(191) });

export const memberInput = z.object({ email, role: z.enum(["owner", "member"]).default("member") });

export const memberRoleInput = z.object({ role: z.enum(["owner", "member"]) });
