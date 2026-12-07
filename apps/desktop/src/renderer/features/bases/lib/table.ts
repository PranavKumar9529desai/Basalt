import { basename, isBasePath, isMarkdownPath } from "@workspace/utils";
import type {
  BaseCellValue,
  BaseLayoutDefinition,
  BaseLayoutId,
  BaseLayoutOptionField,
  BaseResult,
  BaseRow,
  FilterConjunction,
  FilterGroupNode,
  FilterNode,
} from "../types";
import { formatCell } from "./formatCell";

export interface BuiltinPropertyMeta {
  id: string;
  label: string;
  kind: "text" | "number" | "date" | "bool" | "link" | "list";
}

/** All 14 Obsidian 1.15.0 `file.*` properties exposed in Base pickers. */
export const BUILTIN_FILE_PROPERTIES: readonly BuiltinPropertyMeta[] = [
  { id: "file.file", label: "file", kind: "link" },
  { id: "file.name", label: "file name", kind: "text" },
  { id: "file.basename", label: "file base name", kind: "text" },
  { id: "file.fullname", label: "file full name", kind: "text" },
  { id: "file.path", label: "file path", kind: "text" },
  { id: "file.folder", label: "folder", kind: "text" },
  { id: "file.ext", label: "file extension", kind: "text" },
  { id: "file.ctime", label: "created time", kind: "date" },
  { id: "file.mtime", label: "modified time", kind: "date" },
  { id: "file.size", label: "file size", kind: "number" },
  { id: "file.links", label: "file links", kind: "list" },
  { id: "file.backlinks", label: "file backlinks", kind: "list" },
  { id: "file.embeds", label: "file embeds", kind: "list" },
  { id: "file.tags", label: "file tags", kind: "list" },
];

const LIMIT_OPTION = { key: "limit", label: "Limit", kind: "number", min: 0, max: 10000, step: 10, placeholder: "No limit" } as const;
const FOLDERS_FIRST_OPTION = { key: "foldersFirst", label: "Folders first", kind: "toggle", folderOnly: true } as const;

const CARDS_OPTIONS: readonly BaseLayoutOptionField[] = [
  { key: "cardSize", label: "Card size", kind: "number", min: 120, max: 480, step: 20, placeholder: "240" },
  { key: "image", label: "Image property", kind: "property", placeholder: "None" },
  { key: "imageFit", label: "Image fit", kind: "select", options: [{ value: "cover", label: "Cover" }, { value: "contain", label: "Contain" }] },
  { key: "imageAspectRatio", label: "Image aspect ratio", kind: "number", min: 0.25, max: 3, step: 0.25, placeholder: "1" },
  FOLDERS_FIRST_OPTION,
  LIMIT_OPTION,
];

const TABLE_OPTIONS: readonly BaseLayoutOptionField[] = [
  {
    key: "rowHeight",
    label: "Row height",
    kind: "select",
    options: [
      { value: "short", label: "Short", icon: "row-height-short" },
      { value: "medium", label: "Medium", icon: "row-height-medium" },
      { value: "tall", label: "Tall", icon: "row-height-tall" },
      { value: "extratall", label: "Extra tall", icon: "row-height-extra-tall" },
    ],
  },
  LIMIT_OPTION,
];

const LIST_OPTIONS: readonly BaseLayoutOptionField[] = [FOLDERS_FIRST_OPTION, LIMIT_OPTION];
const KANBAN_OPTIONS: readonly BaseLayoutOptionField[] = [LIMIT_OPTION];

/** Declarative `base layout definition` registry (Cards default). */
export const BASE_LAYOUT_DEFINITIONS: readonly BaseLayoutDefinition[] = [
  { id: "cards", label: "Cards", icon: "layout-grid", getViewOptions: () => CARDS_OPTIONS },
  { id: "table", label: "Table", icon: "table", getViewOptions: () => TABLE_OPTIONS },
  { id: "list", label: "List", icon: "list", getViewOptions: () => LIST_OPTIONS },
  { id: "kanban", label: "Kanban", icon: "kanban", getViewOptions: () => KANBAN_OPTIONS },
];

export function getLayoutDefinition(viewType?: string): BaseLayoutDefinition {
  const normalized = (viewType ?? "cards") as BaseLayoutId;
  return (
    BASE_LAYOUT_DEFINITIONS.find((def) => def.id === normalized) ??
    BASE_LAYOUT_DEFINITIONS[0]
  );
}

export interface FilterOperatorOption {
  id: string;
  label: string;
  needsValue: boolean;
}

const op = (id: string, label: string, needsValue = true): FilterOperatorOption => ({ id, label, needsValue });

const EMPTY_OPS: readonly FilterOperatorOption[] = [op("isEmpty", "is empty", false), op("!isEmpty", "is not empty", false)];
const FILE_OPERATORS: readonly FilterOperatorOption[] = [
  op("hasTag", "has tag"), op("!hasTag", "does not have tag"), op("inFolder", "in folder"), op("!inFolder", "not in folder"),
  op("linksTo", "links to"), op("!linksTo", "does not link to"), op("hasProperty", "has property"), op("!hasProperty", "does not have property"),
  op("==", "is"), op("!=", "is not"), op("contains", "contains"),
];
const TEXT_OPERATORS: readonly FilterOperatorOption[] = [op("==", "is"), op("!=", "is not"), op("contains", "contains"), op("!contains", "does not contain"), ...EMPTY_OPS];
const NUMBER_OPERATORS: readonly FilterOperatorOption[] = [op("==", "="), op("!=", "!="), op("<", "<"), op("<=", "<="), op(">", ">"), op(">=", ">="), ...EMPTY_OPS];
const BOOL_OPERATORS: readonly FilterOperatorOption[] = [op("isTrue", "is checked", false), op("isFalse", "is unchecked", false), op("==", "is"), op("!=", "is not")];
const LIST_OPERATORS: readonly FilterOperatorOption[] = [op("contains", "contains"), op("!contains", "does not contain"), ...EMPTY_OPS];

export function operatorsForKind(
  property: string,
  kind?: string,
): readonly FilterOperatorOption[] {
  if (property === "file.file" || property === "file.path") return FILE_OPERATORS;
  if (property.startsWith("file.")) {
    if (kind === "list") return LIST_OPERATORS;
    if (kind === "number" || kind === "date") return NUMBER_OPERATORS;
    return TEXT_OPERATORS;
  }
  if (kind === "number" || kind === "date") return NUMBER_OPERATORS;
  if (kind === "bool") return BOOL_OPERATORS;
  if (kind === "list") return LIST_OPERATORS;
  return TEXT_OPERATORS;
}

function escapeQuoted(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Compile one simple rule to the canonical Bases expression syntax. */
export function compileFilterRule(property: string, operator: string, value: string): string {
  const escaped = escapeQuoted(value);
  const literal = `"${escaped}"`;
  if (operator === "hasTag" || operator === "hasProperty" || operator === "inFolder" || operator === "linksTo") {
    return `file.${operator}(${literal})`;
  }
  if (operator === "!hasTag" || operator === "!hasProperty" || operator === "!inFolder" || operator === "!linksTo") {
    return `!file.${operator.slice(1)}(${literal})`;
  }
  if (operator === "isEmpty") return `${property}.isEmpty()`;
  if (operator === "!isEmpty") return `!${property}.isEmpty()`;
  if (operator === "isTrue") return `${property} == true`;
  if (operator === "isFalse") return `${property} == false`;
  if (operator === "contains") return `contains(${property}, ${literal})`;
  if (operator === "!contains") return `!contains(${property}, ${literal})`;
  if (/^-?\d+(\.\d+)?$/.test(value.trim()) && ["==", "!=", "<", "<=", ">", ">="].includes(operator)) {
    return `${property} ${operator} ${value.trim()}`;
  }
  return `${property} ${operator} ${literal}`;
}

let nextNodeId = 0;
function uid(prefix: string): string {
  nextNodeId += 1;
  return `${prefix}-${nextNodeId}`;
}

const FILE_METHOD_RE = /^(!?)file\.(hasTag|hasProperty|inFolder|linksTo)\("((?:\\.|[^"\\])*)"\)$/;
const CONTAINS_RE = /^(!?)contains\(([^,]+),\s*"((?:\\.|[^"\\])*)"\)$/;
const EMPTY_RE = /^(!?)([A-Za-z0-9_.-]+)\.isEmpty\(\)$/;
const BINARY_RE = /^([A-Za-z0-9_.-]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/;

function unescapeQuoted(raw: string): string {
  return raw.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
}

export function parseFilterLeaf(rawExpr: string): FilterNode {
  const expr = rawExpr.trim();
  const fileMatch = FILE_METHOD_RE.exec(expr);
  if (fileMatch) {
    return {
      id: uid("rule"),
      kind: "rule",
      property: "file.file",
      operator: `${fileMatch[1]}${fileMatch[2]}`,
      value: unescapeQuoted(fileMatch[3]),
    };
  }
  const containsMatch = CONTAINS_RE.exec(expr);
  if (containsMatch) {
    return {
      id: uid("rule"),
      kind: "rule",
      property: containsMatch[2].trim(),
      operator: `${containsMatch[1]}contains`,
      value: unescapeQuoted(containsMatch[3]),
    };
  }
  const emptyMatch = EMPTY_RE.exec(expr);
  if (emptyMatch) {
    return {
      id: uid("rule"),
      kind: "rule",
      property: emptyMatch[2],
      operator: `${emptyMatch[1]}isEmpty`,
      value: "",
    };
  }
  const binMatch = BINARY_RE.exec(expr);
  if (binMatch) {
    const rhs = binMatch[3].trim();
    if (rhs === "true" && binMatch[2] === "==") {
      return { id: uid("rule"), kind: "rule", property: binMatch[1], operator: "isTrue", value: "" };
    }
    if (rhs === "false" && binMatch[2] === "==") {
      return { id: uid("rule"), kind: "rule", property: binMatch[1], operator: "isFalse", value: "" };
    }
    if (rhs.startsWith('"') && rhs.endsWith('"') && rhs.length >= 2) {
      return {
        id: uid("rule"),
        kind: "rule",
        property: binMatch[1],
        operator: binMatch[2],
        value: unescapeQuoted(rhs.slice(1, -1)),
      };
    }
    if (/^-?\d+(\.\d+)?$/.test(rhs)) {
      return {
        id: uid("rule"),
        kind: "rule",
        property: binMatch[1],
        operator: binMatch[2],
        value: rhs,
      };
    }
  }
  return { id: uid("expr"), kind: "expr", expression: expr };
}

function parseFilterNode(raw: unknown): FilterNode {
  if (typeof raw === "string") {
    return parseFilterLeaf(raw);
  }
  if (Array.isArray(raw)) {
    return {
      id: uid("grp"),
      kind: "group",
      conjunction: "and",
      items: raw.map(parseFilterNode),
    };
  }
  if (raw && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    for (const key of ["and", "or", "not"] as const) {
      if (key in record && Array.isArray(record[key])) {
        return {
          id: uid("grp"),
          kind: "group",
          conjunction: key,
          items: (record[key] as unknown[]).map(parseFilterNode),
        };
      }
    }
  }
  return {
    id: uid("expr"),
    kind: "expr",
    expression: typeof raw === "string" ? raw : JSON.stringify(raw ?? ""),
  };
}

/** Normalize raw `.base` `filters` YAML into a structured `FilterGroupNode`. */
export function parseFilterValue(raw: unknown): FilterGroupNode {
  if (raw === null || raw === undefined) {
    return { id: uid("grp"), kind: "group", conjunction: "and", items: [] };
  }
  const node = parseFilterNode(raw);
  if (node.kind === "group") return node;
  return {
    id: uid("grp"),
    kind: "group",
    conjunction: "and",
    items: [node],
  };
}

function serializeFilterNode(node: FilterNode): unknown {
  if (node.kind === "expr") {
    const trimmed = node.expression.trim();
    return trimmed ? trimmed : null;
  }
  if (node.kind === "rule") {
    if (!node.property) return null;
    return compileFilterRule(node.property, node.operator, node.value);
  }
  const children = node.items
    .map(serializeFilterNode)
    .filter((entry): entry is NonNullable<unknown> => entry !== null);
  if (children.length === 0) return null;
  return { [node.conjunction]: children };
}

export function serializeFilterGroup(group: FilterGroupNode): unknown {
  return serializeFilterNode(group);
}

/** Lightweight client-side syntax check before live debounced apply. */
export function validateFilterExpression(expr: string): string | null {
  const trimmed = expr.trim();
  if (!trimmed) return "Expression cannot be empty";
  let inQuote = false;
  let escaped = false;
  let parenDepth = 0;
  for (const ch of trimmed) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuote) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuote = !inQuote;
      continue;
    }
    if (!inQuote) {
      if (ch === "(") parenDepth += 1;
      else if (ch === ")") {
        parenDepth -= 1;
        if (parenDepth < 0) return "Unmatched closing parenthesis";
      }
    }
  }
  if (inQuote) return "Unterminated string literal";
  if (parenDepth !== 0) return "Unbalanced parentheses";
  return null;
}

/** Merge all 14 `file.*` properties with vault-wide catalog and formulas. */
export function collectAvailableProperties(result: BaseResult | null): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const add = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  };
  for (const col of result?.columns ?? []) add(col.id);
  for (const builtin of BUILTIN_FILE_PROPERTIES) add(builtin.id);
  for (const prop of result?.all_properties ?? []) add(prop);
  return ordered;
}

export function formatPropertyLabel(id: string, result: BaseResult | null): string {
  const displayName = result?.properties?.[id]?.displayName;
  if (displayName) return displayName;
  const col = result?.columns.find((c) => c.id === id);
  if (col && col.name !== id) return col.name;
  const builtin = BUILTIN_FILE_PROPERTIES.find((b) => b.id === id);
  if (builtin) return builtin.label;
  if (id.startsWith("formula.")) return id.slice("formula.".length);
  return id;
}

/** Group keys are written as plain YAML scalars, matching the typed key value. */
export function groupKeyScalar(value: BaseCellValue): unknown {
  switch (value.type) {
    case "text":
    case "date":
    case "datetime":
      return value.value;
    case "number":
      return value.value;
    case "checkbox":
      return value.value;
    case "null":
      return null;
    default:
      return undefined;
  }
}

/** Columns the cell editor can write back; formulas and `file.name` stay read-only. */
export function isEditableColumn(column: BaseResult["columns"][number]): boolean {
  return column.id !== "file.name" && !column.id.startsWith("formula.");
}

/** Properties only exist on notes — editing an asset would inject a YAML block into a file type that has none. */
export function isEditableNotePath(path: string): boolean {
  return isMarkdownPath(path) && !isBasePath(path);
}

/** Parse edited cell text into a typed `BaseCellValue` matching the column kind. */
export function parseEditedCellValue(
  current: BaseCellValue | undefined,
  columnKind: BaseResult["columns"][number]["kind"],
  text: string,
): BaseCellValue {
  if (current?.type === "checkbox") {
    return { type: "checkbox", value: text === "true" || text === "1" };
  }
  if (current?.type === "number" || columnKind === "number") {
    const parsed = Number.parseFloat(text);
    return Number.isFinite(parsed) ? { type: "number", value: parsed } : { type: "null" };
  }
  return { type: "text", value: text };
}

/** Merge persisted child-name `manual_order` with the current visible rows. */
export function resolveManualPathOrder(
  visibleRows: readonly BaseRow[],
  savedManualOrder?: readonly string[],
): string[] {
  if (!savedManualOrder?.length) {
    return visibleRows.map((row) => row.path);
  }
  const byName = new Map(visibleRows.map((row) => [basename(row.path), row.path]));
  const ordered = savedManualOrder
    .map((name) => byName.get(name))
    .filter((path): path is string => Boolean(path));
  for (const row of visibleRows) {
    if (!ordered.includes(row.path)) {
      ordered.push(row.path);
    }
  }
  return ordered;
}

/** Export the current result as CSV: header row, then one row per result row. */
export function exportCsv(result: BaseResult): void {
  try {
    const quote = (text: string) =>
      text.includes(",") ? `"${text.replace(/"/g, '""')}"` : text;
    const header = result.columns.map((column) => quote(column.name)).join(",");
    const body = result.rows
      .map((row) => result.columns.map((column) => quote(formatCell(row.cells[column.id]))).join(","))
      .join("\n");
    const blob = new Blob([`${header}\n${body}\n`], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${result.view}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Export is best-effort; a blocked download is swallowed silently.
  }
}

export const CONJUNCTION_OPTIONS: ReadonlyArray<{
  value: FilterConjunction;
  label: string;
}> = [
  { value: "and", label: "All the following are true" },
  { value: "or", label: "Any of the following are true" },
  { value: "not", label: "None of the following are true" },
];

export function updateFilterNode(
  group: FilterGroupNode,
  targetId: string,
  updater: (node: FilterNode) => FilterNode | null,
): FilterGroupNode {
  const items: FilterNode[] = [];
  for (const item of group.items) {
    if (item.id === targetId) {
      const updated = updater(item);
      if (updated) items.push(updated);
    } else {
      items.push(item.kind === "group" ? updateFilterNode(item, targetId, updater) : item);
    }
  }
  return { ...group, items };
}

export function appendFilterNode(group: FilterGroupNode, groupId: string, node: FilterNode): FilterGroupNode {
  if (group.id === groupId) return { ...group, items: [...group.items, node] };
  return {
    ...group,
    items: group.items.map((item) => (item.kind === "group" ? appendFilterNode(item, groupId, node) : item)),
  };
}

export function setFilterGroupConjunction(group: FilterGroupNode, groupId: string, conjunction: FilterConjunction): FilterGroupNode {
  if (group.id === groupId) return { ...group, conjunction };
  return {
    ...group,
    items: group.items.map((item) =>
      item.kind === "group" ? setFilterGroupConjunction(item, groupId, conjunction) : item,
    ),
  };
}

export function hasInvalidFilterExpression(group: FilterGroupNode): boolean {
  return group.items.some((item) =>
    item.kind === "expr"
      ? validateFilterExpression(item.expression) !== null
      : item.kind === "group" && hasInvalidFilterExpression(item),
  );
}
