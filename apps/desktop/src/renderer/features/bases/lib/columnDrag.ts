/** Pure column-drag geometry: preview ordering over committed columns. */

export interface ColumnRect {
  id: string;
  left: number;
  width: number;
}

/**
 * Columns in preview order: ids present in the preview lead in preview
 * sequence; any column the preview does not know keeps its relative order
 * at the end (a refresh can change the committed set mid-drag).
 */
export function orderColumnsByIds<T extends { id: string }>(
  columns: readonly T[],
  previewIds: readonly string[] | null | undefined,
): T[] {
  if (!previewIds || previewIds.length === 0) return [...columns];
  const byId = new Map(columns.map((column) => [column.id, column]));
  const ordered: T[] = [];
  const seen = new Set<string>();
  for (const id of previewIds) {
    const column = byId.get(id);
    if (column && !seen.has(id)) {
      seen.add(id);
      ordered.push(column);
    }
  }
  for (const column of columns) {
    if (!seen.has(column.id)) ordered.push(column);
  }
  return ordered;
}
