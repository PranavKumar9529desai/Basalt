import {
  isComposerGridOptionSelected,
  moveComposerGridHighlight,
} from "../lib/composerGrid";
import "./promptGrid.css";

export interface PromptGridOption {
  readonly id: string;
  readonly label: string;
}

export interface PromptGridOptions {
  readonly title: string;
  readonly ariaLabel?: string;
  readonly options: readonly PromptGridOption[];
  readonly columns: number;
  readonly value?: string;
  readonly onPick: (id: string) => void;
  /** Fires when pointer/keyboard movement changes the highlighted cell. */
  readonly onHighlight?: (index: number) => void;
}

export interface PromptGridHandle {
  readonly element: HTMLElement;
  readonly listbox: HTMLElement;
  getHighlight(): number;
  setHighlight(index: number): void;
  move(delta: number): void;
  commit(): void;
}

/**
 * The shared table-size grid: one DOM implementation for the composer's
 * `grid` step and the context-menu Insert Table flyout. Owns the live
 * dimension label, the selected N×M rectangle, pointer hover, keyboard
 * movement and ARIA state.
 */
export function mountPromptGrid({
  title,
  ariaLabel,
  options,
  columns,
  value,
  onPick,
  onHighlight,
}: PromptGridOptions): PromptGridHandle {
  const width = Math.max(1, columns);
  const initialIndex =
    value === undefined
      ? 0
      : Math.max(
          0,
          options.findIndex((option) => option.id === value),
        );
  let highlight = 0;

  const element = document.createElement("div");
  element.className = "prompt-grid";
  element.dataset.menuGrid = "";

  const header = document.createElement("div");
  header.className = "prompt-grid-header";
  const titleEl = document.createElement("span");
  titleEl.className = "prompt-grid-title";
  titleEl.textContent = title;
  const dimensionEl = document.createElement("span");
  dimensionEl.className = "prompt-grid-dimension";
  header.append(titleEl, dimensionEl);

  const listbox = document.createElement("div");
  listbox.className = "prompt-grid-matrix";
  listbox.setAttribute("role", "listbox");
  listbox.setAttribute("aria-label", ariaLabel ?? "Table size");
  listbox.setAttribute("aria-multiselectable", "true");
  listbox.tabIndex = -1;
  listbox.style.setProperty("--prompt-grid-columns", String(width));

  const cells: HTMLElement[] = [];
  options.forEach((option, index) => {
    const cell = document.createElement("div");
    cell.className = "prompt-grid-cell";
    cell.setAttribute("role", "option");
    cell.setAttribute("aria-label", option.label);
    cell.tabIndex = -1;
    cell.addEventListener("mousedown", (event) => event.preventDefault());
    cell.addEventListener("pointerenter", () => {
      if (index === highlight) return;
      setHighlight(index);
      onHighlight?.(index);
    });
    cell.addEventListener("click", () => onPick(option.id));
    cells.push(cell);
    listbox.appendChild(cell);
  });

  const setHighlight = (index: number): void => {
    highlight =
      options.length === 0
        ? 0
        : Math.max(0, Math.min(options.length - 1, index));
    cells.forEach((cell, cellIndex) => {
      const selected = isComposerGridOptionSelected(
        cellIndex,
        highlight,
        width,
      );
      cell.setAttribute("aria-selected", String(selected));
      cell.dataset.selected = String(selected);
      cell.dataset.active = String(cellIndex === highlight);
    });
    dimensionEl.textContent = options[highlight]?.label ?? "";
  };

  const move = (delta: number): void => {
    if (options.length === 0) return;
    const next = moveComposerGridHighlight(
      highlight,
      delta,
      width,
      options.length,
    );
    if (next === highlight) return;
    setHighlight(next);
    onHighlight?.(next);
  };

  const commit = (): void => {
    const option = options[highlight];
    if (option) onPick(option.id);
  };

  listbox.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) return;
    switch (event.key) {
      case "ArrowRight":
        move(1);
        break;
      case "ArrowLeft":
        move(-1);
        break;
      case "ArrowDown":
        move(width);
        break;
      case "ArrowUp":
        move(-width);
        break;
      case "Enter":
      case " ":
        commit();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  setHighlight(initialIndex);
  element.append(header, listbox);
  return {
    element,
    listbox,
    getHighlight: () => highlight,
    setHighlight,
    move,
    commit,
  };
}
