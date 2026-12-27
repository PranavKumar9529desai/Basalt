/** One selection rule for every prompt grid: the highlighted cell selects the
 *  N×M rectangle above-left of it, and movement clamps at the grid edges. */
export function isComposerGridOptionSelected(
  index: number,
  highlight: number,
  columns: number,
): boolean {
  const selectedRow = Math.floor(highlight / columns);
  const selectedColumn = highlight % columns;
  const row = Math.floor(index / columns);
  const column = index % columns;
  return row <= selectedRow && column <= selectedColumn;
}

export function moveComposerGridHighlight(
  index: number,
  delta: number,
  columns: number,
  optionCount: number,
): number {
  if (optionCount <= 0) return 0;
  const width = Math.max(1, columns);
  if (Math.abs(delta) === width) {
    const row = Math.floor(index / width);
    const column = index % width;
    const rows = Math.ceil(optionCount / width);
    const nextRow = Math.max(0, Math.min(rows - 1, row + Math.sign(delta)));
    const candidate = nextRow * width + column;
    return candidate < optionCount ? candidate : index;
  }
  return Math.max(0, Math.min(optionCount - 1, index + delta));
}
