import { z } from "zod";
import { CHANNELS, COLUMN_TYPES, type FilterGroup, type FilterNode } from "./types";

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
  columns: z.array(columnInput).min(1, "Add at least one column").max(100),
});

export const updateDatabaseInput = z.object({
  name: z.string().trim().min(1).max(191).optional(),
  description: z.string().trim().max(5000).optional().nullable(),
});

export const updateColumnInput = z.object({
  name: z.string().trim().min(1).max(191).optional(),
  required: z.boolean().optional(),
  options: z.array(z.string().trim().min(1)).optional(),
  position: z.number().int().optional(),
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

export const queryInput = z.object({
  filter: filterGroup.optional(),
  sorts: sortRules,
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(500).default(50),
});

export const viewInput = z.object({
  name: z.string().trim().min(1, "View name is required").max(191),
  filter: filterGroup,
  sorts: sortRules,
});

export const updateViewInput = viewInput.partial();

export const recordInput = z.object({ data: z.record(z.string(), z.unknown()) });

export const actionInput = z.object({
  channel: z.enum(CHANNELS),
  recipientKey: z.string().min(1, "Pick a recipient column"),
  subject: z.string().max(500).optional(),
  body: z.string().trim().min(1, "Message is required").max(10000),
  dedupe: z.boolean().default(true),
});
