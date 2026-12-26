import { expectSuccess, type TypedValue } from "@workspace/platform";
import { TASK_SIGNIFIER_SCHEMA } from "@workspace/editor/task-signifier-schema";
import { formatCell, listItemsFromCell } from "./formatCell";
import { pathFromRowId, rowKey } from "./rowIdentity";
import { requireBasesEndpoints } from "./basesHost";
import { getBasesFeatureState } from "./basesFeatureState";

export interface ValueOptionsRow {
  path: string;
  row_id?: string;
  line_description?: string;
  cells: { [key: string]: TypedValue | undefined };
}

export interface DeriveValueOptionsArgs {
  propertyId: string;
  rows: readonly ValueOptionsRow[];
  rowKey?: string;
  currentValue?: TypedValue;
  excludeValues?: readonly string[];
  vaultTags?: readonly string[];
  maxOptions?: number;
}

export type ValueEditorKind = "select" | "text" | "list";

export interface ValueOption {
  value: string;
  label: string;
}

export interface ValueOptions {
  editorKind: ValueEditorKind;
  freeText: boolean;
  values: readonly ValueOption[];
}

const DEFAULT_MAX_OPTIONS = 20;

const CANONICAL_VALUES: Readonly<Record<string, readonly string[]>> = {
  status: TASK_SIGNIFIER_SCHEMA.statuses.map((row) => row.name),
  priority: TASK_SIGNIFIER_SCHEMA.priorities.map((row) => row.name),
};

function isTaskRow(row: ValueOptionsRow): boolean {
  return rowKey(row) !== row.path;
}

function cellForRow(
  row: ValueOptionsRow,
  propertyId: string,
): TypedValue | undefined {
  if (propertyId === "file.tags") {
    return row.cells["file.tags"] ?? row.cells["tags"];
  }
  if (propertyId === "tags") {
    return row.cells["tags"] ?? row.cells["file.tags"];
  }
  return row.cells[propertyId];
}

function toOptions(values: readonly string[]): ValueOption[] {
  return values.map((value) => ({ value, label: value }));
}

function cleanTagValue(raw: string): string {
  return raw.trim().replace(/^#/, "");
}

/** Vault-wide tag suggestions ahead of visible-row values, present items excluded. */
export function mergeTagOptions(
  vaultTags: readonly string[],
  visibleOptions: readonly ValueOption[],
  excludeValues?: readonly string[],
  maxOptions?: number,
): ValueOption[] {
  const cap = maxOptions ?? DEFAULT_MAX_OPTIONS;
  const excluded = new Set((excludeValues ?? []).map(cleanTagValue));
  const seen = new Set<string>();
  const out: ValueOption[] = [];
  const push = (raw: string) => {
    const value = cleanTagValue(raw);
    if (!value || seen.has(value) || excluded.has(value)) return;
    seen.add(value);
    out.push({ value, label: value });
  };
  for (const tag of vaultTags) push(tag);
  for (const option of visibleOptions) push(option.value);
  return out.slice(0, cap);
}

/** Vault tag autocomplete for a settled prefix; failures yield no suggestions. */
export async function fetchVaultTagValues(prefix: string): Promise<string[]> {
  try {
    const tags = await requireBasesEndpoints().queries
      .autocomplete_tags({ prefix: cleanTagValue(prefix) })
      .then(expectSuccess);
    return Array.isArray(tags) ? tags.map((tag) => String(tag)) : [];
  } catch (err) {
    const state = getBasesFeatureState();
    if (state && !state.vaultTagLookupWarned) {
      state.vaultTagLookupWarned = true;
      console.warn("Vault tag lookup failed; tag suggestions unavailable.", err);
    }
    return [];
  }
}

/**
 * Derives the value options for one property from a loaded-rows snapshot.
 * Task status/priority values come from the canonical task-signifier schema
 * as a closed set; other properties list canonical values first, then the
 * distinct observed values in sorted order.
 */
export function deriveValueOptions({
  propertyId,
  rows,
  rowKey: targetRowKey,
  currentValue,
  excludeValues,
  vaultTags,
  maxOptions,
}: DeriveValueOptionsArgs): ValueOptions {
  const cap = maxOptions ?? DEFAULT_MAX_OPTIONS;
  const canonical = CANONICAL_VALUES[propertyId] ?? [];
  const currentRow =
    targetRowKey === undefined
      ? undefined
      : rows.find((row) => rowKey(row) === targetRowKey);
  const taskContext =
    targetRowKey !== undefined
      ? currentRow !== undefined
        ? isTaskRow(currentRow)
        : pathFromRowId(targetRowKey) !== targetRowKey
      : rows.length > 0 && rows.every(isTaskRow);

  if (canonical.length > 0 && taskContext) {
    return {
      editorKind: "select",
      freeText: false,
      values: toOptions(canonical.slice(0, cap)),
    };
  }

  const currentCell =
    currentValue ??
    (currentRow ? cellForRow(currentRow, propertyId) : undefined);
  const listLike =
    propertyId === "file.tags" ||
    propertyId === "tags" ||
    currentCell?.type === "list" ||
    rows.some((row) => cellForRow(row, propertyId)?.type === "list");

  const excluded = new Set<string>(excludeValues ?? []);
  if (listLike) {
    for (const item of listItemsFromCell(currentCell)) excluded.add(item);
  }

  const ordered: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    if (value === "" || seen.has(value) || excluded.has(value)) return;
    seen.add(value);
    ordered.push(value);
  };

  for (const value of canonical) push(value);

  if (!listLike && currentCell) push(formatCell(currentCell));

  if (listLike) {
    for (const tag of vaultTags ?? []) push(cleanTagValue(tag));
    const observed = new Set<string>();
    for (const row of rows) {
      for (const item of listItemsFromCell(cellForRow(row, propertyId))) {
        observed.add(item);
      }
    }
    for (const value of Array.from(observed).sort()) push(value);
  } else {
    const observed = new Set<string>();
    for (const row of rows) {
      const value = formatCell(cellForRow(row, propertyId));
      if (value !== "") observed.add(value);
    }
    for (const value of Array.from(observed).sort()) push(value);
  }

  // Suggestions serve closed, short value sets only. `description` is task-line
  // prose, and any set containing a long value is prose-shaped too; those
  // cells edit as plain text. Larger short-value sets are capped below
  // instead of dropping suggestions entirely.
  const proseLike =
    !listLike &&
    (propertyId === "description" ||
      ordered.some((value) => value.length > 32));
  return {
    editorKind: listLike ? "list" : "text",
    freeText: true,
    values: proseLike ? [] : toOptions(ordered.slice(0, cap)),
  };
}

/** Stale-line guard token for a task row: its current description cell. */
export function expectedLineForRow(
  rows: readonly ValueOptionsRow[] | undefined,
  rowId: string,
): string | undefined {
  const row = rows?.find((candidate) => rowKey(candidate) === rowId);
  if (row?.line_description) return row.line_description;
  const description = row?.cells.description;
  return description?.type === "text" ? description.value : undefined;
}
