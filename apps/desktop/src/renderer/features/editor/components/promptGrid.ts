import {
  isComposerGridOptionSelected,
  type ComposerGrid,
} from "../lib/composerGrid";
import "./promptGrid.css";

export interface MountPromptGridOptions {
  readonly title: string;
  readonly ariaLabel?: string;
  readonly grid: ComposerGrid;
}

export interface PromptGridHandle {
  readonly element: HTMLElement;
  readonly listbox: HTMLElement;
  destroy(): void;
}

/**
 * DOM adapter for the shared table-size grid controller: renders the live
 * dimension label, selected N×M rectangle, ARIA state, pointer hover and click,
 * and local keyboard movement. The composer overlay and Insert ▸ flyout both
 * mount their controller through this adapter.
 */
export function mountPromptGrid({
  title,
  ariaLabel,
  grid,
}: MountPromptGridOptions): PromptGridHandle {
  const { options, columns } = grid;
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
  listbox.style.setProperty("--prompt-grid-columns", String(columns));

  const cells: HTMLElement[] = [];
  options.forEach((option, index) => {
    const cell = document.createElement("div");
    cell.className = "prompt-grid-cell";
    cell.setAttribute("role", "option");
    cell.setAttribute("aria-label", option.label);
    cell.tabIndex = -1;
    cell.addEventListener("mousedown", (event) => event.preventDefault());
    cell.addEventListener("pointerenter", () => {
      grid.setHighlight(index);
    });
    cell.addEventListener("click", () => grid.pick(index));
    cells.push(cell);
    listbox.appendChild(cell);
  });

  const sync = (): void => {
    const highlight = grid.getHighlight();
    cells.forEach((cell, cellIndex) => {
      const selected = isComposerGridOptionSelected(
        cellIndex,
        highlight,
        columns,
      );
      cell.setAttribute("aria-selected", String(selected));
      cell.dataset.selected = String(selected);
      cell.dataset.active = String(cellIndex === highlight);
    });
    dimensionEl.textContent = options[highlight]?.label ?? "";
  };

  listbox.addEventListener("keydown", (event) => {
    grid.handleKey(event);
  });

  const unsubscribe = grid.subscribe(sync);
  sync();
  element.append(header, listbox);
  return {
    element,
    listbox,
    destroy() {
      unsubscribe();
    },
  };
}
