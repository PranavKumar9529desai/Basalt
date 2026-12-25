import { isBasePath, isMarkdownPath } from "@workspace/utils";
import type {
  BaseLayoutDefinition,
  BaseLayoutId,
  BaseLayoutOptionField,
  BaseResult,
  ColumnKind,
  FilterConjunction,
  FilterGroupNode,
  FilterNode,
  PropertyDescriptor,
} from "../types";

export interface FilterOperatorOption {
  id: string;
  label: string;
  needsValue: boolean;
}

/**
 * Pure bases table/filter engine factory. The UI barrel's `table.ts` creates
 * one shared instance to preserve its historical module-level node id
 * sequence; the boot-safe runtime creates its own instance so reset leaves the
 * UI sequence undisturbed.
 */
export function createBasesTableCore() {
  const LIMIT_OPTION = { key: "limit", label: "Limit", kind: "number", min: 0, max: 10000, step: 10, placeholder: "No limit" } as const;

  const CARDS_OPTIONS: readonly BaseLayoutOptionField[] = [
    { key: "cardSize", label: "Card size", kind: "number", min: 120, max: 480, step: 20, placeholder: "240" },
    { key: "image", label: "Image property", kind: "property", placeholder: "None" },
    { key: "imageFit", label: "Image fit", kind: "select", options: [{ value: "cover", label: "Cover" }, { value: "contain", label: "Contain" }] },
    { key: "imageAspectRatio", label: "Image aspect ratio", kind: "number", min: 0.25, max: 3, step: 0.25, placeholder: "1" },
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

  const LIST_OPTIONS: readonly BaseLayoutOptionField[] = [LIMIT_OPTION];
  const KANBAN_OPTIONS: readonly BaseLayoutOptionField[] = [LIMIT_OPTION];

  /** Declarative `base layout definition` registry (Cards default). */
  const BASE_LAYOUT_DEFINITIONS: readonly BaseLayoutDefinition[] = [
    { id: "cards", label: "Cards", icon: "layout-grid", getViewOptions: () => CARDS_OPTIONS },
    { id: "table", label: "Table", icon: "table", getViewOptions: () => TABLE_OPTIONS },
    { id: "list", label: "List", icon: "list", getViewOptions: () => LIST_OPTIONS },
    { id: "kanban", label: "Kanban", icon: "kanban", getViewOptions: () => KANBAN_OPTIONS },
  ];

  function getLayoutDefinition(viewType?: string): BaseLayoutDefinition {
    const normalized = (viewType ?? "cards") as BaseLayoutId;
    return (
      BASE_LAYOUT_DEFINITIONS.find((def) => def.id === normalized) ??
      BASE_LAYOUT_DEFINITIONS[0]
    );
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

  function operatorsForKind(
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
  function compileFilterRule(property: string, operator: string, value: string): string {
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

  function resetNodeIds(): void {
    nextNodeId = 0;
  }

  const FILE_METHOD_RE = /^(!?)file\.(hasTag|hasProperty|inFolder|linksTo)\("((?:\\.|[^"\\])*)"\)$/;
  const CONTAINS_RE = /^(!?)contains\(([^,]+),\s*"((?:\\.|[^"\\])*)"\)$/;
  const EMPTY_RE = /^(!?)([A-Za-z0-9_.-]+)\.isEmpty\(\)$/;
  const BINARY_RE = /^([A-Za-z0-9_.-]+)\s*(==|!=|<=|>=|<|>)\s*(.+)$/;

  function unescapeQuoted(raw: string): string {
    return raw.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }

  function parseFilterLeaf(rawExpr: string): FilterNode {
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
  function parseFilterValue(raw: unknown): FilterGroupNode {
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

  function serializeFilterGroup(group: FilterGroupNode): unknown {
    return serializeFilterNode(group);
  }

  /** Lightweight client-side syntax check before live debounced apply. */
  function validateFilterExpression(expr: string): string | null {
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

  /** Property ids offered by the pickers: the Rust catalog, in catalog order. */
  function collectAvailableProperties(result: BaseResult | null): string[] {
    const descriptors = result?.properties;
    if (descriptors && descriptors.length > 0) {
      return descriptors.map((descriptor) => descriptor.id);
    }
    return (result?.columns ?? []).map((column) => column.id);
  }

  function propertyDescriptor(
    result: BaseResult | null,
    id: string,
  ): PropertyDescriptor | undefined {
    return result?.properties.find((descriptor) => descriptor.id === id);
  }

  function propertyKind(result: BaseResult | null, id: string): ColumnKind | undefined {
    return (
      propertyDescriptor(result, id)?.kind ??
      result?.columns.find((column) => column.id === id)?.kind
    );
  }

  function formatPropertyLabel(id: string, result: BaseResult | null): string {
    const descriptor = propertyDescriptor(result, id);
    if (descriptor) return descriptor.label;
    const col = result?.columns.find((c) => c.id === id);
    if (col && col.name !== id) return col.name;
    if (id.startsWith("formula.")) return id.slice("formula.".length);
    return id;
  }

  /** Properties only exist on notes — editing an asset would inject a YAML block into a file type that has none. */
  function isEditableNotePath(path: string): boolean {
    return isMarkdownPath(path) && !isBasePath(path);
  }

  const CONJUNCTION_OPTIONS: ReadonlyArray<{
    value: FilterConjunction;
    label: string;
  }> = [
    { value: "and", label: "All the following are true" },
    { value: "or", label: "Any of the following are true" },
    { value: "not", label: "None of the following are true" },
  ];

  function updateFilterNode(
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

  function appendFilterNode(group: FilterGroupNode, groupId: string, node: FilterNode): FilterGroupNode {
    if (group.id === groupId) return { ...group, items: [...group.items, node] };
    return {
      ...group,
      items: group.items.map((item) => (item.kind === "group" ? appendFilterNode(item, groupId, node) : item)),
    };
  }

  function setFilterGroupConjunction(group: FilterGroupNode, groupId: string, conjunction: FilterConjunction): FilterGroupNode {
    if (group.id === groupId) return { ...group, conjunction };
    return {
      ...group,
      items: group.items.map((item) =>
        item.kind === "group" ? setFilterGroupConjunction(item, groupId, conjunction) : item,
      ),
    };
  }

  function hasInvalidFilterExpression(group: FilterGroupNode): boolean {
    return group.items.some((item) =>
      item.kind === "expr"
        ? validateFilterExpression(item.expression) !== null
        : item.kind === "group" && hasInvalidFilterExpression(item),
    );
  }

  return {
    BASE_LAYOUT_DEFINITIONS,
    getLayoutDefinition,
    operatorsForKind,
    compileFilterRule,
    parseFilterLeaf,
    parseFilterValue,
    serializeFilterGroup,
    validateFilterExpression,
    collectAvailableProperties,
    propertyDescriptor,
    propertyKind,
    formatPropertyLabel,
    isEditableNotePath,
    CONJUNCTION_OPTIONS,
    updateFilterNode,
    appendFilterNode,
    setFilterGroupConjunction,
    hasInvalidFilterExpression,
    resetNodeIds,
  };
}

export type BasesTableCore = ReturnType<typeof createBasesTableCore>;
