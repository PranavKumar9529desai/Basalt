import type { PropertyMutationSkipCode } from "./commands";

export type PropertyApplyRefusalCode =
  | "read-only-property"
  | "folder-row"
  | "missing-guard"
  | "unknown-row"
  | "transport"
  | "no-due-date"
  | PropertyMutationSkipCode;

const REFUSAL_REASONS: Record<PropertyApplyRefusalCode, string> = Object.freeze({
  "read-only-property": "read-only property",
  readOnlyProperty: "read-only property",
  "folder-row": "folder row",
  "missing-guard": "missing task-line guard",
  "unknown-row": "row no longer present",
  transport: "transport failed",
  "no-due-date": "no due date to shift",
  staleRow: "stale row",
  invalidValue: "invalid value",
  invalidFrontmatter: "invalid frontmatter",
  emptyProperty: "empty property",
  notMarkdown: "not a markdown note",
});

export function propertyRefusalReason(code: PropertyApplyRefusalCode): string {
  return REFUSAL_REASONS[code];
}

export function formatBatchApplyNotice(
  applied: number,
  total: number,
  refusals: readonly { readonly code: PropertyApplyRefusalCode }[],
): string | null {
  if (refusals.length === 0) return null;
  const reasons = [
    ...new Set(refusals.map((entry) => propertyRefusalReason(entry.code))),
  ].join(", ");
  const counts =
    applied > 0
      ? `Applied to ${applied} of ${total} rows; ${refusals.length} skipped`
      : `No rows updated; ${refusals.length} skipped`;
  return `${counts} (${reasons}).`;
}
