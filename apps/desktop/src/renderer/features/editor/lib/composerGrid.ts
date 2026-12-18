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
  optionCount: number,
): number {
  return Math.min(optionCount - 1, Math.max(0, index + delta));
}
