// Message keys for values the app stores as codes (operators), so every code has one place to look up.
import type { ColumnType, Operator } from "@/lib/types";
import type { MessageKey } from "./translate";

// Email and phone columns filter like text, so they share its operator names.
const OPERATOR_GROUP = {
  text: "text",
  email: "text",
  phone: "text",
  number: "number",
  date: "date",
  boolean: "boolean",
  select: "select",
} as const satisfies Record<ColumnType, string>;

/** The message key naming a filter operator for a column type, e.g. ("email", "contains") -> "operators.text.contains". */
export function operatorKey(type: ColumnType, op: Operator): MessageKey {
  return `operators.${OPERATOR_GROUP[type]}.${op}` as MessageKey;
}
