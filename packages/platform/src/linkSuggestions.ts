import type { Suggestion } from "./generated/types/Suggestion";

/** Renderer-friendly form of one suggest-index row for link pickers. */
export interface LinkSuggestionView {
  name: string;
  path: string;
  type: Suggestion["kind"];
  title: string;
  linkTarget: string;
  folder: string;
  ambiguous: boolean;
  leafKind: Suggestion["leafKind"];
  backlinks: number;
  indices: Suggestion["indices"];
  indicesBasis: Suggestion["indicesBasis"];
}

/** The one mapping from the vault suggest index's row to a link picker row. */
export function toLinkSuggestion(row: Suggestion): LinkSuggestionView {
  return {
    name: row.name,
    path: row.path,
    type: row.kind,
    title: row.title,
    linkTarget: row.linkTarget,
    folder: row.folder,
    ambiguous: row.ambiguous,
    leafKind: row.leafKind,
    backlinks: row.backlinks,
    indices: row.indices,
    indicesBasis: row.indicesBasis,
  };
}

export function toLinkSuggestions(
  rows: readonly Suggestion[],
): LinkSuggestionView[] {
  return rows.map(toLinkSuggestion);
}
