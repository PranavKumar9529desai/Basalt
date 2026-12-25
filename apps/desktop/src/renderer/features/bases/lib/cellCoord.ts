/** Selection coordinate in the flat sparse row-index space (headers excluded). */
export interface CellCoord {
  rowIndex: number;
  colIndex: number;
}

export function sameCellCoord(
  a: CellCoord | null,
  b: CellCoord | null,
): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.rowIndex === b.rowIndex &&
      a.colIndex === b.colIndex)
  );
}
