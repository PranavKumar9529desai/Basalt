import type { EditorCapabilities } from "../capabilities";
import { createCodeToggleButton } from "./code-toggle-button";
import { setTableRawMode } from "./table-state";
import type { TableBlockModel } from "../tables/model";
import type { TableRenderCallbacks } from "../tables/render";

// ---------------------------------------------------------------------------
// Table interactive chrome — code toggle button plus the two "add" strips.
//
// Obsidian puts the add affordances on the table's own edges instead of on
// floating buttons: `.table-col-btn` is a full-height strip at
// `inset-inline-start: 100%` and `.table-row-btn` a full-width strip at
// `top: 100%`, both invisible until hovered (`opacity: 0` → `1`) and both
// living in a gutter the widget reserves through padding. The strip is the hit
// target, so the "+" is always flush with the edge of the table it acts on — no
// ghost cells, no hover zones, no layout shift while the pointer moves.
//
// The "Add row / Add column" tooltip is not part of that strip hover: it is
// gated on the "+" icon's own hover box, so sliding along a column or row edge
// never pops a label the pointer is not on.
//
// `.cm-table-container` is sized `fit-content`, so `100%` below resolves to the
// table box, exactly like Obsidian's `.table-wrapper`.
// ---------------------------------------------------------------------------

const PLUS_ICON =
  '<span class="cm-table-add-icon"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></span>';

function appendEdgeStrip(
  container: HTMLElement,
  className: string,
  tooltip: string,
  onClick: () => void,
): HTMLElement {
  const strip = document.createElement("button");
  strip.className = className;
  strip.type = "button";
  strip.setAttribute("aria-label", tooltip);
  // Chip tooltip, same convention as the floating formatting toolbar.
  strip.dataset.tooltip = tooltip;
  strip.innerHTML = PLUS_ICON;
  strip.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  container.appendChild(strip);
  return strip;
}

/**
 * Append the Live Preview interactive chrome to `container`: code-toggle
 * button (top-right), add-column strip on the right edge, add-row strip on the
 * bottom edge.
 */
export function buildInteractiveChrome(
  model: TableBlockModel,
  capabilities: EditorCapabilities | undefined,
  container: HTMLElement,
  cbs: TableRenderCallbacks,
): void {
  // 1. Code toggle button (Live Preview only)
  if (model.isLive && capabilities) {
    const codeBtn = createCodeToggleButton(
      capabilities,
      (cap) => {
        const lineFrom = cap.lineAt(model.from).from;
        const lineTo = cap.lineAt(model.to).to;
        cap.dispatch({
          effects: setTableRawMode.of({ from: lineFrom, to: lineTo }),
          selection: { anchor: model.from },
        });
      },
      { className: "cm-table-btn-code" },
    );
    if (codeBtn) container.appendChild(codeBtn);
  }

  // 2. Add-column strip — right edge of the table, full table height.
  appendEdgeStrip(
    container,
    "cm-table-btn-col cm-table-add-col-btn",
    "Add column to the right",
    () => cbs.onAddColumn(),
  );

  // 3. Add-row strip — bottom edge of the table, full table width.
  appendEdgeStrip(
    container,
    "cm-table-btn-row cm-table-add-row-btn",
    "Add row below",
    () => cbs.onAddRow(),
  );
}
