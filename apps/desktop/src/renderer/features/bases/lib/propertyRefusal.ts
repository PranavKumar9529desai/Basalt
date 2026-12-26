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
