import type { DocViewNode, OverlayRect } from "@workspace/editor/lens";
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";

export interface EditorLensStructureState {
  readonly nodes: readonly DocViewNode[];
  readonly truncated: boolean;
  readonly rects: readonly OverlayRect[];
}

export interface EditorLensStructureHandle {
  readonly element: HTMLElement;
  update(state: EditorLensStructureState): void;
  destroy(): void;
}

const ACTION_BUTTON_CLASS =
  "inline-flex h-7 cursor-pointer items-center justify-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-transparent px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]";

/** Mount the native tile-tree table and measured-rect map. */
export function mountEditorLensStructure(
  onMeasure: () => void,
): EditorLensStructureHandle {
  let destroyed = false;
  const section = document.createElement("section");
  section.className = "flex flex-col gap-2";

  const header = document.createElement("header");
  header.className = "flex items-center justify-between";
  const title = document.createElement("h3");
  title.className = "sat-type-compact text-[var(--sat-text-secondary)]";

  const measureBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className: ACTION_BUTTON_CLASS,
    onClick: () => {
      if (!destroyed) onMeasure();
    },
  });
  measureBtn.element.textContent = "Refresh layout";
  header.append(title, measureBtn.element);

  const rectMap = document.createElement("div");
  rectMap.className =
    "relative h-28 w-full overflow-hidden rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]";

  const tableWrap = document.createElement("div");
  tableWrap.className =
    "max-h-64 overflow-auto rounded border border-[var(--sat-layout-border)]";
  const table = document.createElement("table");
  table.className = "w-full text-left sat-type-compact";
  const thead = document.createElement("thead");
  thead.className =
    "sticky top-0 bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)]";
  const headRow = document.createElement("tr");
  for (const label of ["tile", "range", "dom", "widget"]) {
    const th = document.createElement("th");
    th.className = "px-2 py-1";
    th.textContent = label;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  const tbody = document.createElement("tbody");
  tbody.className = "text-[var(--sat-text-secondary)]";
  table.append(thead, tbody);
  tableWrap.appendChild(table);

  section.append(header, rectMap, tableWrap);

  const update = (state: EditorLensStructureState): void => {
    if (destroyed) return;
    title.textContent = `rendered tiles (${state.nodes.length}${state.truncated ? "+" : ""})`;

    rectMap.replaceChildren();
    rectMap.hidden = state.rects.length === 0;
    for (let index = 0; index < state.rects.length; index += 1) {
      const rect = state.rects[index]!;
      const box = document.createElement("div");
      box.className =
        "absolute border border-[var(--sat-accent-primary)]";
      box.style.left = `${rect.left}px`;
      box.style.top = `${rect.top}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
      rectMap.appendChild(box);
    }

    tbody.replaceChildren();
    for (
      let index = 0;
      index < Math.min(state.nodes.length, 120);
      index += 1
    ) {
      const node = state.nodes[index]!;
      const row = document.createElement("tr");
      row.className = "border-t border-[var(--sat-layout-border)]";
      const cells = [
        node.kind,
        `${node.from}–${node.to}`,
        `${node.tag}${node.className ? `.${node.className.split(" ")[0]}` : ""}`,
        node.widget ?? "—",
      ];
      for (const text of cells) {
        const cell = document.createElement("td");
        cell.className = "px-2 py-0.5";
        cell.textContent = text;
        row.appendChild(cell);
      }
      tbody.appendChild(row);
    }
  };

  return {
    element: section,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      measureBtn.destroy();
      section.remove();
    },
  };
}
