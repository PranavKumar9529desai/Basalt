export interface SearchScopeDefinition {
  prefix: string;
  singular: string;
  plural: string;
}

const SEARCH_SCOPES: readonly SearchScopeDefinition[] = [
  { prefix: ":d", singular: "drawing", plural: "drawings" },
  { prefix: ":c", singular: "canvas", plural: "canvases" },
  { prefix: ":b", singular: "board", plural: "boards" },
  { prefix: ":t", singular: "task", plural: "tasks" },
  { prefix: ":k", singular: "calendar", plural: "calendars" },
  { prefix: ":m", singular: "note", plural: "notes" },
] as const;

export function resolveSearchScope(
  query: string,
): SearchScopeDefinition | undefined {
  const trimmed = query.trimStart();
  return SEARCH_SCOPES.find((scope) => trimmed.startsWith(scope.prefix));
}
