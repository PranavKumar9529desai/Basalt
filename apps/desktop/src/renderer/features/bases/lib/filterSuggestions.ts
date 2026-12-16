import { suggestFiles } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import type { IconName } from "@workspace/ui/components/icons";
import { dirname } from "@workspace/utils";
import type { BaseCellValue, BaseResult } from "../types";
import { formatCell } from "./formatCell";
import {
  collectAvailableProperties,
  formatPropertyLabel,
  propertyKind,
} from "./table";

export interface FilterValueSuggestion {
  value: string;
  label: string;
  icon?: IconName;
}

const FOLDER_PROPERTIES = new Set(["file.folder"]);
const FOLDER_OPERATORS = new Set(["inFolder", "!inFolder"]);
const TAG_PROPERTIES = new Set(["file.tags", "tags"]);
const TAG_OPERATORS = new Set(["hasTag", "!hasTag"]);
const PROPERTY_OPERATORS = new Set(["hasProperty", "!hasProperty"]);
const FILE_PROPERTIES = new Set([
  "file.file",
  "file.name",
  "file.basename",
  "file.fullname",
  "file.path",
  "file.links",
  "file.backlinks",
  "file.embeds",
]);
const FILE_OPERATORS = new Set(["linksTo", "!linksTo"]);

function pushUnique(
  seen: Set<string>,
  out: FilterValueSuggestion[],
  value: string,
  label = value,
  icon?: IconName,
) {
  const trimmed = value.trim();
  if (!trimmed || seen.has(trimmed)) return;
  seen.add(trimmed);
  out.push({ value: trimmed, label, icon });
}

function collectRowValues(
  result: BaseResult | null,
  property: string,
): string[] {
  if (!result) return [];
  const values: string[] = [];
  for (const row of result.rows) {
    const cell: BaseCellValue | undefined = row.cells[property];
    if (!cell) continue;
    if (cell.type === "list") {
      for (const item of cell.items) {
        const text = formatCell(item).trim();
        if (text) values.push(text);
      }
    } else {
      const text = formatCell(cell).trim();
      if (text) values.push(text);
    }
  }
  return values;
}

function collectFolders(
  result: BaseResult | null,
  vaultFolders?: string[],
): FilterValueSuggestion[] {
  const seen = new Set<string>();
  const out: FilterValueSuggestion[] = [];
  for (const folder of vaultFolders ?? []) {
    pushUnique(seen, out, folder, folder, "folder");
  }
  if (result) {
    for (const row of result.rows) {
      const cell = row.cells["file.folder"];
      if (cell) {
        pushUnique(seen, out, formatCell(cell), formatCell(cell), "folder");
      }
      const parent = dirname(row.path);
      if (parent && parent !== ".") {
        pushUnique(seen, out, parent, parent, "folder");
      }
    }
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

async function collectTags(
  result: BaseResult | null,
  query: string,
): Promise<FilterValueSuggestion[]> {
  const seen = new Set<string>();
  const out: FilterValueSuggestion[] = [];
  const prefix = query.trim().replace(/^#/, "");
  try {
    const tags = await getViewEndpoints().queries.autocomplete_tags({ prefix });
    if (Array.isArray(tags)) {
      for (const tag of tags) {
        const clean = String(tag).replace(/^#/, "");
        pushUnique(seen, out, clean, `#${clean}`);
      }
    }
  } catch {
    // Fallback to row tags when IPC is unavailable (e.g. unit tests).
  }
  for (const tag of collectRowValues(result, "file.tags")) {
    const clean = tag.replace(/^#/, "");
    pushUnique(seen, out, clean, `#${clean}`);
  }
  return out;
}

async function collectFiles(
  result: BaseResult | null,
  property: string,
  query: string,
): Promise<FilterValueSuggestion[]> {
  const seen = new Set<string>();
  const out: FilterValueSuggestion[] = [];
  const usePath = property === "file.path" || property === "file.fullname";
  try {
    const suggestions = await suggestFiles(getViewEndpoints(), {
      query: query.trim(),
      mode: "link",
      limit: 20,
    });
    if (Array.isArray(suggestions)) {
      for (const item of suggestions) {
        const val = usePath ? item.path : item.title || item.path;
        pushUnique(seen, out, val, val, "file-text");
      }
    }
  } catch {
    // Fallback to row values when IPC is unavailable.
  }
  for (const val of collectRowValues(result, property)) {
    pushUnique(seen, out, val, val, "file-text");
  }
  return out;
}

export async function getFilterValueSuggestions(params: {
  property: string;
  operator: string;
  query: string;
  result: BaseResult | null;
  vaultFolders?: string[];
  limit?: number;
}): Promise<FilterValueSuggestion[]> {
  const {
    property,
    operator,
    query,
    result,
    vaultFolders,
    limit = 25,
  } = params;
  const needle = query.trim().toLowerCase();

  let candidates: FilterValueSuggestion[];
  if (FOLDER_PROPERTIES.has(property) || FOLDER_OPERATORS.has(operator)) {
    candidates = collectFolders(result, vaultFolders);
  } else if (TAG_PROPERTIES.has(property) || TAG_OPERATORS.has(operator)) {
    candidates = await collectTags(result, query);
  } else if (PROPERTY_OPERATORS.has(operator)) {
    candidates = collectAvailableProperties(result).map((id) => ({
      value: id,
      label: formatPropertyLabel(id, result),
    }));
  } else if (
    FILE_PROPERTIES.has(property) ||
    FILE_OPERATORS.has(operator) ||
    propertyKind(result, property) === "link"
  ) {
    candidates = await collectFiles(result, property, query);
  } else {
    const seen = new Set<string>();
    candidates = [];
    for (const val of collectRowValues(result, property)) {
      pushUnique(seen, candidates, val, val);
    }
    candidates.sort((a, b) => a.label.localeCompare(b.label));
  }

  const filtered = needle
    ? candidates.filter(
        (item) =>
          item.label.toLowerCase().includes(needle) ||
          item.value.toLowerCase().includes(needle),
      )
    : candidates;

  return filtered.slice(0, limit);
}
