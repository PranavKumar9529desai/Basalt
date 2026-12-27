/** One deep grid controller for every prompt grid: the highlighted cell selects
 *  the N×M rectangle above-left of it, movement clamps at the grid edges, and
 *  pointer/keyboard handlers route through the same state. The composer overlay
 *  and the Insert ▸ flyout are DOM adapters over this instance. */
export interface ComposerGridOption {
  readonly id: string;
  readonly label: string;
}

export interface ComposerGridOptions {
  readonly options: readonly ComposerGridOption[];
  readonly columns: number;
  readonly value?: string;
  readonly onPick: (id: string) => void;
  readonly onHighlight?: (index: number) => void;
}

export interface ComposerGrid {
  readonly options: readonly ComposerGridOption[];
  readonly columns: number;
  getHighlight(): number;
  setHighlight(index: number): void;
  move(delta: number): void;
  pick(index: number): void;
  commit(): void;
  handleKey(event: KeyboardEvent): boolean;
  subscribe(listener: () => void): () => void;
}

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

export function createComposerGrid({
  options,
  columns,
  value,
  onPick,
  onHighlight,
}: ComposerGridOptions): ComposerGrid {
  const width = Math.max(1, columns);
  const initialIndex =
    value === undefined
      ? 0
      : Math.max(
          0,
          options.findIndex((option) => option.id === value),
        );
  let highlight =
    options.length === 0
      ? 0
      : Math.max(0, Math.min(options.length - 1, initialIndex));
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of Array.from(listeners)) listener();
  };

  const setHighlight = (index: number): void => {
    const next =
      options.length === 0
        ? 0
        : Math.max(0, Math.min(options.length - 1, index));
    if (next === highlight) return;
    highlight = next;
    emit();
    onHighlight?.(next);
  };

  const move = (delta: number): void => {
    if (options.length === 0) return;
    setHighlight(
      moveComposerGridHighlight(highlight, delta, width, options.length),
    );
  };

  const commit = (): void => {
    const option = options[highlight];
    if (option) onPick(option.id);
  };

  const pick = (index: number): void => {
    setHighlight(index);
    commit();
  };

  const handleKey = (event: KeyboardEvent): boolean => {
    if (event.defaultPrevented) return false;
    let delta: number | null = null;
    switch (event.key) {
      case "ArrowRight":
        delta = 1;
        break;
      case "ArrowLeft":
        delta = -1;
        break;
      case "ArrowDown":
        delta = width;
        break;
      case "ArrowUp":
        delta = -width;
        break;
      case "Enter":
        commit();
        event.preventDefault();
        event.stopPropagation();
        return true;
      default:
        return false;
    }
    move(delta);
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  return {
    options,
    columns: width,
    getHighlight: () => highlight,
    setHighlight,
    move,
    pick,
    commit,
    handleKey,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
