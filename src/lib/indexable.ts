import type { ColumnType } from "./types";

/** Column types that can have a lookup index. Safe to import in the browser. */
export const INDEXABLE_TYPES: ColumnType[] = ["text", "number", "email", "phone", "date", "select"];
export const isIndexable = (type: ColumnType) => INDEXABLE_TYPES.includes(type);
