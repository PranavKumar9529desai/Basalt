import {
  isComposerGridOptionSelected,
  moveComposerGridHighlight,
} from "../lib/composerGrid";

export interface ContextMenuGridOptions {
  options: readonly { id: string; label: string }[];
  columns: number;
  value?: string;
  onPick: (id: string) => void;
}

export interface ContextMenuGrid {
  el: HTMLElement;
  focus: () => void;
}

/**
 * The table size picker as plain DOM: header with the live dimension label and
 * a keyboard-navigable cell matrix. Same selection rectangle as the
 * composer's grid step, so both surfaces read one rule.
 */
export function createMenuGrid({
  options,
  columns,
  value,
  onPick,
}: ContextMenuGridOptions): ContextMenuGrid {
  let highlight = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );

  const wrapper = document.createElement("div");

  const header = document.createElement("div");
  header.className = "context-menu-grid-header";
  const title = document.createElement("span");
  title.className = "context-menu-grid-title";
  title.textContent = "Insert table";
  const dimension = document.createElement("span");
  dimension.className = "context-menu-grid-dimension";
  header.append(title, dimension);

  const grid = document.createElement("div");
  grid.className = "context-menu-grid";
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", "Table size");
  grid.setAttribute("aria-multiselectable", "true");
  grid.tabIndex = -1;

  const cells: HTMLElement[] = [];
  const update = () => {
    cells.forEach((cell, index) => {
      const selected = isComposerGridOptionSelected(index, highlight, columns);
      cell.setAttribute("aria-selected", String(selected));
      cell.dataset.selected = String(selected);
      cell.dataset.active = String(index === highlight);
    });
    dimension.textContent = options[highlight]?.label ?? "";
  };

  options.forEach((option, index) => {
    const cell = document.createElement("div");
    cell.className = "context-menu-grid-cell";
    cell.setAttribute("role", "option");
    cell.setAttribute("aria-label", option.label);
    cell.tabIndex = -1;
    cell.addEventListener("pointerenter", () => {
      highlight = index;
      update();
    });
    cell.addEventListener("click", () => onPick(option.id));
    cells.push(cell);
    grid.append(cell);
  });

  grid.style.gridTemplateColumns = `repeat(${columns}, 28px)`;
  grid.addEventListener("keydown", (event) => {
    const move = (delta: number) => {
      highlight = moveComposerGridHighlight(highlight, delta, options.length);
      update();
    };
    switch (event.key) {
      case "ArrowRight":
        move(1);
        break;
      case "ArrowLeft":
        move(-1);
        break;
      case "ArrowDown":
        move(columns);
        break;
      case "ArrowUp":
        move(-columns);
        break;
      case "Enter": {
        const option = options[highlight];
        if (option) onPick(option.id);
        break;
      }
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  update();
  wrapper.append(header, grid);
  return { el: wrapper, focus: () => grid.focus({ preventScroll: true }) };
}
