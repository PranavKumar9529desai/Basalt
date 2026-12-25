/**
 * Native collapsible Archive panel: restores archived cards to the first lane
 * or deletes them permanently with agent-confirm gating.
 */
import {
  mountVanillaButton,
  type VanillaButtonOptions,
  type VanillaControl,
} from "@workspace/ui/components/ui/vanilla-primitive";
import type { Archive as ArchiveModel } from "../../types";
import { cardCount, displayTitle } from "../../lib/board";
import { appendIcon, cx } from "./dom";

export interface NativeArchiveOptions {
  readonly onRestore: (entryIndex: number) => void;
  readonly onDelete: (entryIndex: number) => void;
}

export interface NativeArchiveHandle {
  readonly element: HTMLDivElement;
  update(archive: ArchiveModel | null): void;
  destroy(): void;
}

export function mountNativeArchive(
  initial: NativeArchiveOptions,
): NativeArchiveHandle {
  let current = initial;
  let archive: ArchiveModel | null = null;
  let open = false;
  const actionControls: Array<VanillaControl<VanillaButtonOptions>> = [];

  const root = document.createElement("div");
  root.className =
    "shrink-0 border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]";
  root.hidden = true;

  const headerBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
    type: "button",
    className:
      "flex h-8 w-full justify-start gap-1.5 rounded-none px-3 sat-type-body font-normal text-[var(--sat-text-secondary)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
    onClick: () => {
      open = !open;
      renderList();
    },
  });
  appendIcon(headerBtn.element, "archive", {
    size: 14,
    className: "h-3.5 w-3.5",
  });
  const label = document.createElement("span");
  label.textContent = "Archive";
  const meta = document.createElement("span");
  meta.className = "ml-auto flex items-center gap-1";
  const countEl = document.createElement("span");
  countEl.className =
    "rounded-full bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-label tabular-nums";
  const chevron = appendIcon(meta, "chevron-down", {
    size: 14,
    className: "h-3.5 w-3.5 transition-transform",
  });
  meta.insertBefore(countEl, meta.firstChild);
  headerBtn.element.append(label, meta);

  const listEl = document.createElement("div");
  listEl.className =
    "flex max-h-40 flex-col gap-1 overflow-y-auto border-t border-[var(--sat-layout-border)] px-2 py-2";
  listEl.hidden = true;

  root.append(headerBtn.element, listEl);

  const clearList = () => {
    for (const control of actionControls) control.destroy();
    actionControls.length = 0;
    listEl.replaceChildren();
  };

  const renderList = () => {
    clearList();
    listEl.hidden = !open;
    if (chevron) {
      chevron.setAttribute(
        "class",
        cx(
          "h-3.5 w-3.5 transition-transform",
          open && "rotate-180",
        ),
      );
    }
    if (!open || !archive || archive.entries.length === 0) return;
    archive.entries.forEach((entry, entryIndex) => {
      if (typeof entry === "string") {
        const raw = document.createElement("div");
        raw.className = "h-1";
        raw.setAttribute("aria-hidden", "true");
        listEl.appendChild(raw);
        return;
      }
      const title = displayTitle(entry);
      const row = document.createElement("div");
      row.className =
        "flex items-center gap-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 py-1.5";
      row.setAttribute("data-kanban-card", "");
      row.setAttribute("data-lane", "-1");
      row.setAttribute("data-entry", String(entryIndex));
      const titleEl = document.createElement("span");
      titleEl.className =
        "min-w-0 flex-1 truncate sat-type-body text-[var(--sat-text-secondary)] line-through";
      titleEl.textContent = title;

      const restoreBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
        type: "button",
        ariaLabel: `Restore card "${title}"`,
        className:
          "inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
        onClick: () => current.onRestore(entryIndex),
      });
      appendIcon(restoreBtn.element, "archive", {
        size: 14,
        className: "h-3.5 w-3.5",
      });

      const deleteBtn: VanillaControl<VanillaButtonOptions> = mountVanillaButton({
        type: "button",
        ariaLabel: `Delete card "${title}" permanently`,
        className:
          "inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--sat-state-danger)] hover:bg-[var(--sat-surface-3)]",
        attributes: {
          "data-agent-confirm": `Deletes the archived card "${title}" permanently`,
        },
        onClick: () => current.onDelete(entryIndex),
      });
      appendIcon(deleteBtn.element, "trash", {
        size: 14,
        className: "h-3.5 w-3.5",
      });

      actionControls.push(restoreBtn, deleteBtn);
      row.append(titleEl, restoreBtn.element, deleteBtn.element);
      listEl.appendChild(row);
    });
  };

  const update = (nextArchive: ArchiveModel | null) => {
    archive = nextArchive;
    const visible =
      nextArchive !== null && nextArchive.entries.length > 0;
    root.hidden = !visible;
    if (!visible) {
      clearList();
      return;
    }
    countEl.textContent = String(cardCount(nextArchive.entries));
    renderList();
  };

  update(null);

  return {
    element: root,
    update,
    destroy() {
      clearList();
      headerBtn.destroy();
      root.remove();
    },
  };
}
