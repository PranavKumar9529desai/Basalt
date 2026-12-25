/**
 * Native imperative toolbar for the File Explorer view (ADR-0151).
 * Uses `mountVanillaButton`, `mountVanillaToggle`, `mountVanillaMenu`,
 * `mountVanillaTooltip`, and pure `@workspace/icons` SVG glyphs.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaMenu,
  mountVanillaTooltip,
  mountVanillaToggle,
  type VanillaControl,
  type VanillaMenuEntry,
  type VanillaTooltip,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { VAULT_SORT_OPTIONS } from "../../features/vault/runtime";
import type { FileSortOrder } from "../../features/vault/types";

const TOOLBAR_BUTTON_CLASS =
  "inline-flex h-6 w-7 items-center justify-center rounded-[var(--sat-radius-md)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] cursor-pointer select-none outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] transition-colors";
const TOGGLE_ACTIVE_CLASS =
  "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]";

export interface FileExplorerToolbarState {
  readonly sortOrder: FileSortOrder;
  readonly autoReveal: boolean;
  readonly hasOpenFolders: boolean;
}

export interface FileExplorerToolbarCallbacks {
  onNewNote: () => void;
  onNewFolder: () => void;
  onSortOrderChange: (order: FileSortOrder) => void;
  onToggleAutoReveal: () => void;
  onExpandOrCollapseAll: () => void;
}

export interface FileExplorerToolbarHandle {
  readonly element: HTMLDivElement;
  update(next: Partial<FileExplorerToolbarState>): void;
  destroy(): void;
}

function makeIcon(name: string): SVGSVGElement | null {
  return createIconSvg(name, { size: 16, stroke: 2 });
}

export function mountFileExplorerToolbarView(
  containerEl: HTMLElement,
  initialState: FileExplorerToolbarState,
  callbacks: FileExplorerToolbarCallbacks,
): FileExplorerToolbarHandle {
  const disposables = new DisposableStore();
  let state: FileExplorerToolbarState = { ...initialState };
  let sortMenuOpen = false;
  let destroyed = false;
  const tooltips: VanillaTooltip[] = [];
  const controls: Array<VanillaControl<unknown>> = [];

  const header = document.createElement("div");
  header.setAttribute("data-slot", "nav-header");
  header.className =
    "flex flex-wrap items-center justify-center gap-0.5 p-2 text-[var(--sat-text-muted)]";

  const row = document.createElement("div");
  row.className = "flex items-center justify-center gap-0.5";

  const addTooltip = (triggerEl: HTMLElement, text: string): VanillaTooltip => {
    const tip = mountVanillaTooltip({ triggerEl, text, side: "bottom" });
    tooltips.push(tip);
    return tip;
  };

  // New note
  const newNoteBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "New note",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      if (!destroyed) callbacks.onNewNote();
    },
  });
  const newNoteIcon = makeIcon("file-plus");
  if (newNoteIcon) newNoteBtn.element.appendChild(newNoteIcon);
  addTooltip(newNoteBtn.element, "New note");
  controls.push(newNoteBtn as VanillaControl<unknown>);

  // New folder
  const newFolderBtn = mountVanillaButton({
    type: "button",
    ariaLabel: "New folder",
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      if (!destroyed) callbacks.onNewFolder();
    },
  });
  const newFolderIcon = makeIcon("folder-plus");
  if (newFolderIcon) newFolderBtn.element.appendChild(newFolderIcon);
  addTooltip(newFolderBtn.element, "New folder");
  controls.push(newFolderBtn as VanillaControl<unknown>);

  // Sort order menu
  const buildSortItems = (): VanillaMenuEntry[] =>
    VAULT_SORT_OPTIONS.map((opt) => ({
      value: opt.id,
      label: opt.label,
      trailingIcon:
        state.sortOrder === opt.id
          ? createIconSvg("check", {
              size: 14,
              stroke: 2,
              className: "shrink-0 text-[var(--sat-accent-primary)]",
            })
          : null,
    }));

  const sortMenu = mountVanillaMenu({
    open: false,
    side: "bottom",
    align: "center",
    sideOffset: 4,
    ariaLabel: "Change sort order",
    triggerClassName: TOOLBAR_BUTTON_CLASS,
    className:
      "z-50 min-w-52 max-h-[min(var(--available-height),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none",
    items: buildSortItems(),
    onOpenChange: (nextOpen) => {
      sortMenuOpen = nextOpen;
      sortMenu.setOpen(nextOpen);
    },
    onAction: (value) => {
      sortMenuOpen = false;
      sortMenu.setOpen(false);
      if (!destroyed) callbacks.onSortOrderChange(value as FileSortOrder);
    },
  });
  const sortIcon = makeIcon("arrows-sort");
  if (sortIcon && sortMenu.trigger) sortMenu.trigger.appendChild(sortIcon);
  if (sortMenu.trigger) addTooltip(sortMenu.trigger, "Change sort order");

  // Auto-reveal toggle
  const autoRevealBtn = mountVanillaToggle({
    ariaLabel: "Auto-reveal active file",
    pressed: state.autoReveal,
    className: state.autoReveal
      ? `${TOOLBAR_BUTTON_CLASS} ${TOGGLE_ACTIVE_CLASS}`
      : TOOLBAR_BUTTON_CLASS,
    onPressedChange: () => {
      if (!destroyed) callbacks.onToggleAutoReveal();
    },
  });
  const autoRevealIcon = makeIcon("focus2");
  if (autoRevealIcon) autoRevealBtn.element.appendChild(autoRevealIcon);
  addTooltip(autoRevealBtn.element, "Auto-reveal active file");
  controls.push(autoRevealBtn as VanillaControl<unknown>);

  // Expand / collapse all
  const expandLabel = () => (state.hasOpenFolders ? "Collapse all" : "Expand all");
  const expandBtn = mountVanillaButton({
    type: "button",
    ariaLabel: expandLabel(),
    className: TOOLBAR_BUTTON_CLASS,
    onClick: () => {
      if (!destroyed) callbacks.onExpandOrCollapseAll();
    },
  });
  const expandTooltip = addTooltip(expandBtn.element, expandLabel());
  controls.push(expandBtn as VanillaControl<unknown>);

  const syncExpandIcon = () => {
    const icon = makeIcon(state.hasOpenFolders ? "fold" : "fold-down");
    expandBtn.element.replaceChildren(...(icon ? [icon] : []));
    const label = expandLabel();
    expandBtn.update({ ariaLabel: label });
    expandTooltip.update({ text: label });
  };
  syncExpandIcon();

  row.append(
    newNoteBtn.element,
    newFolderBtn.element,
    sortMenu.trigger!,
    autoRevealBtn.element,
    expandBtn.element,
  );
  header.appendChild(row);
  containerEl.replaceChildren(header);

  return {
    element: header,
    update(next) {
      if (destroyed) return;
      const prev = state;
      state = { ...state, ...next };
      if (prev.sortOrder !== state.sortOrder) {
        sortMenu.update({ items: buildSortItems() });
        if (sortMenuOpen) sortMenu.setOpen(true);
      }
      if (prev.autoReveal !== state.autoReveal) {
        autoRevealBtn.update({
          pressed: state.autoReveal,
          className: state.autoReveal
            ? `${TOOLBAR_BUTTON_CLASS} ${TOGGLE_ACTIVE_CLASS}`
            : TOOLBAR_BUTTON_CLASS,
        });
      }
      if (prev.hasOpenFolders !== state.hasOpenFolders) {
        syncExpandIcon();
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      for (const tip of tooltips) tip.destroy();
      tooltips.length = 0;
      sortMenu.destroy();
      for (const ctrl of controls) ctrl.destroy();
      controls.length = 0;
      header.remove();
    },
  };
}
