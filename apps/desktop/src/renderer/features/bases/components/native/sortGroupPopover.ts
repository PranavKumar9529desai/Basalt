/**
 * Native Vanilla TS + Signal Bases Sort and Group popovers (ADR-0151).
 * Search, active sort rows with drag-reorder and direction toggles, and
 * grouped-property commits all run over vanilla-primitive controls.
 */
import { createIconSvg } from "@workspace/icons";
import { reorderIds } from "@workspace/ui/components/searchable-picker";
import {
  mountVanillaButton,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { targetIndexForSlots, type DragSlot } from "@workspace/ui/lib/dragTarget";
import {
  DisposableStore,
  effect,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import { catalogPickerOptions, formatPropertyLabel } from "../../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import type { BaseSort } from "../ListBody.helpers";
import { mountNativePicker, type NativePickerHandle } from "./picker";

export interface NativeSortPopoverOptions {
  readonly result: ReadonlySignal<BaseResult | null>;
  readonly activeSort: ReadonlySignal<BaseSort[]>;
  readonly patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  readonly onNotice: (message: string) => void;
  readonly container?: HTMLElement;
}

export interface NativeSortPopoverHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  setOpen(open: boolean): void;
  destroy(): void;
}

function directionLabel(direction: BaseSort["direction"]): string {
  return direction === "asc" ? "Asc" : "Desc";
}

function createDirectionPill(
  direction: BaseSort["direction"],
  property: string,
  _label: string,
  onToggle: () => void,
) {
  const button = mountVanillaButton({
    type: "button",
    ariaLabel: `Toggle sort direction for ${property} (currently ${direction === "asc" ? "ascending" : "descending"})`,
    className:
      "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[var(--sat-surface-3)] px-2 py-0.5 sat-type-micro text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]",
    onClick: onToggle,
  });
  const icon = createIconSvg(direction === "asc" ? "arrow-up" : "arrow-down", {
    size: 11,
  });
  if (icon) button.element.appendChild(icon);
  const text = document.createElement("span");
  text.textContent = directionLabel(direction);
  button.element.appendChild(text);
  button.element.dataset.sortDirection = property;
  button.element.setAttribute(
    "aria-label",
    `Toggle sort direction for ${property} (currently ${direction === "asc" ? "ascending" : "descending"})`,
  );
  return button;
}

export function mountSortPopover(
  options: NativeSortPopoverOptions,
): NativeSortPopoverHandle {
  const disposables = new DisposableStore();
  let open = false;
  let disposed = false;
  let contentPicker: NativePickerHandle | null = null;
  let activeDragCleanup: (() => void) | null = null;
  let previewSort: BaseSort[] | null = null;
  const rowButtons: Array<{ destroy(): void }> = [];

  const patchError = (err: unknown) => options.onNotice(String(err));
  const commitSort = (next: BaseSort[]) => {
    void options.patch({ sort: next.length ? next : null }).catch(patchError);
  };

  const currentSort = () =>
    previewSort ?? [...options.activeSort.get()];

  const toggleSort = (id: string) => {
    const active = options.activeSort.get();
    const current = active.find((entry) => entry.property === id);
    const direction = current
      ? current.direction === "asc"
        ? "desc"
        : null
      : "asc";
    const next: BaseSort[] = direction
      ? current
        ? active.map((entry) =>
            entry.property === id ? { ...entry, direction } : entry,
          )
        : [...active, { property: id, direction }]
      : active.filter((entry) => entry.property !== id);
    previewSort = null;
    commitSort(next);
    renderContent();
  };

  const toggleDirection = (property: string) => {
    commitSort(
      options.activeSort
        .get()
        .map((entry) =>
          entry.property === property
            ? {
                ...entry,
                direction: entry.direction === "asc" ? "desc" : "asc",
              }
            : entry,
        ),
    );
    previewSort = null;
    renderContent();
  };

  const removeSort = (property: string) => {
    commitSort(
      options.activeSort.get().filter((entry) => entry.property !== property),
    );
    previewSort = null;
    renderContent();
  };

  const beginDrag = (event: PointerEvent, fromIndex: number) => {
    if (event.button !== 0 || activeDragCleanup) return;
    event.preventDefault();
    event.stopPropagation();
    const container = contentPicker?.element;
    if (!container) return;
    const startX = event.clientX;
    const startY = event.clientY;
    let current = [...currentSort()];
    let from = fromIndex;
    let activated = false;
    let ghost: HTMLElement | null = null;
    let frozenSlots: DragSlot[] = [];
    const removeGhost = () => {
      ghost?.remove();
      ghost = null;
    };
    const onMove = (moveEvent: PointerEvent) => {
      if (!activated) {
        if (
          Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4
        ) {
          return;
        }
        activated = true;
        const rows = Array.from(
          container.querySelectorAll<HTMLElement>("[data-sort-index]"),
        );
        frozenSlots = rows.map((row) => {
          const rect = row.getBoundingClientRect();
          return { start: rect.top, size: rect.height };
        });
        const source = container.querySelector<HTMLElement>(
          `[data-sort-index="${from}"]`,
        );
        if (!source) return;
        const rect = source.getBoundingClientRect();
        ghost = source.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-reflow-key");
        ghost.setAttribute("aria-hidden", "true");
        for (const el of ghost.querySelectorAll("[id]")) el.removeAttribute("id");
        ghost.style.position = "fixed";
        ghost.style.left = `${rect.left}px`;
        ghost.style.top = `${rect.top}px`;
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        ghost.style.margin = "0";
        ghost.style.pointerEvents = "none";
        ghost.style.zIndex = "80";
        ghost.style.background = "var(--sat-surface-3)";
        ghost.style.borderRadius = "var(--sat-radius-sm)";
        document.body.appendChild(ghost);
      }
      if (ghost) {
        ghost.style.transform = `translate(${moveEvent.clientX - startX}px, ${moveEvent.clientY - startY}px)`;
      }
      const target = targetIndexForSlots(frozenSlots, moveEvent.clientY, from);
      if (target !== from) {
        const ids = reorderIds(
          current.map((entry) => entry.property),
          from,
          target,
        );
        const byId = new Map(current.map((entry) => [entry.property, entry]));
        current = ids.map((id) => byId.get(id)!);
        previewSort = current;
        commitSort(current);
        from = target;
        renderContent();
      }
    };
    const cleanup = () => {
      removeGhost();
      previewSort = null;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", cleanup);
      document.removeEventListener("pointercancel", cleanup);
      if (activeDragCleanup === cleanup) activeDragCleanup = null;
      renderContent();
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", cleanup);
    document.addEventListener("pointercancel", cleanup);
    activeDragCleanup = cleanup;
  };

  const renderBeforeList = (): HTMLElement | null => {
    const active = currentSort();
    if (active.length === 0) return null;
    const result = options.result.get();
    const sortOptions = catalogPickerOptions(result);
    for (const btn of rowButtons) btn.destroy();
    rowButtons.length = 0;
    const wrap = document.createElement("div");
    wrap.className = "px-2 pt-1 pb-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]";
    wrap.textContent = "Sort order";
    const list = document.createElement("div");
    list.className = "flex flex-col gap-0.5";
    active.forEach((entry, index) => {
      const label = formatPropertyLabel(entry.property, result);
      const icon = sortOptions.find((option) => option.id === entry.property)?.icon;
      const row = document.createElement("div");
      row.dataset.reflowKey = entry.property;
      row.dataset.sortIndex = String(index);
      row.className = "flex items-center gap-1.5 rounded-[5px] px-1 py-1";

      const grip = mountVanillaButton({
        type: "button",
        ariaLabel: `Reorder ${label}`,
        className:
          "h-7 w-5 shrink-0 cursor-grab px-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)] active:cursor-grabbing",
        attributes: { tabindex: -1 },
        onClick: () => undefined,
      });
      const gripIcon = createIconSvg("grip-vertical", { size: 12 });
      if (gripIcon) grip.element.appendChild(gripIcon);
      disposables.addEventListener(grip.element, "pointerdown", (event) => {
        beginDrag(event as PointerEvent, index);
      });
      rowButtons.push(grip);

      const indexBadge = document.createElement("span");
      indexBadge.className =
        "grid size-4 shrink-0 place-items-center rounded-full bg-[var(--sat-accent-primary)] sat-type-micro text-[var(--sat-text-inverse)]";
      indexBadge.textContent = String(index + 1);

      row.append(grip.element, indexBadge);
      if (icon) {
        const iconEl = createIconSvg(icon, {
          size: 14,
          className: "shrink-0 text-[var(--sat-text-muted)]",
        });
        if (iconEl) row.appendChild(iconEl);
      }
      const labelEl = document.createElement("span");
      labelEl.className =
        "min-w-0 flex-1 truncate sat-type-compact text-[var(--sat-text-primary)]";
      labelEl.textContent = label;
      row.appendChild(labelEl);

      const pill = createDirectionPill(entry.direction, entry.property, label, () =>
        toggleDirection(entry.property),
      );
      rowButtons.push(pill);
      row.appendChild(pill.element);

      const remove = mountVanillaButton({
        type: "button",
        ariaLabel: `Remove sort ${label}`,
        className:
          "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]",
        onClick: () => removeSort(entry.property),
      });
      const closeIcon = createIconSvg("close", { size: 12 });
      if (closeIcon) remove.element.appendChild(closeIcon);
      rowButtons.push(remove);
      row.appendChild(remove.element);

      list.appendChild(row);
    });
    const holder = document.createElement("div");
    holder.append(wrap, list);
    return holder;
  };

  const renderContent = () => {
    if (!contentPicker || disposed) return;
    const result = options.result.get();
    const active = options.activeSort.get();
    const pickerOptions = catalogPickerOptions(result)
      .filter((option) => option.id !== "file.file" && option.id !== "file.backlinks")
      .map((option) => {
        const activeEntry = active.find((entry) => entry.property === option.id);
        return {
          ...option,
          trailingDirection: activeEntry?.direction,
        };
      });
    contentPicker.update({
      options: pickerOptions,
      selectedId: undefined,
      searchLabel: "Sort properties",
      searchPlaceholder: "Sort by…",
      listLabel: "Sort properties",
      beforeList: renderBeforeList,
      onSelect: (opt) => toggleSort(opt.id),
      closeOnSelect: false,
      onEscape: () => setOpen(false),
    });
  };

  const triggerEl = document.createElement("button");
  triggerEl.type = "button";
  triggerEl.className =
    "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
  const triggerIcon = createIconSvg("sort", { size: 13 });
  if (triggerIcon) triggerEl.appendChild(triggerIcon);
  const triggerLabel = document.createElement("span");
  triggerLabel.textContent = "Sort";
  triggerEl.appendChild(triggerLabel);
  const countEl = document.createElement("span");
  countEl.className = "sat-type-micro text-[var(--sat-text-muted)]";
  triggerEl.appendChild(countEl);

  const updateCount = () => {
    const count = options.activeSort.get().length;
    countEl.textContent = count > 0 ? `(${count})` : "";
  };
  updateCount();
  disposables.add(
    effect(() => {
      options.activeSort.get();
      updateCount();
    }).dispose,
  );

  const popover = mountVanillaPopover({
    triggerEl,
    open,
    align: "end",
    container: options.container,
    contentAttributes: { "data-bases-sort-popover": "" },
    className:
      "z-50 min-w-[260px] max-w-[calc(100vw-24px)] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (nextOpen) => {
      if (nextOpen === open) return;
      setOpen(nextOpen);
    },
    onContentChange: (content) => {
      contentPicker?.destroy();
      contentPicker = null;
      if (!content) return;
      contentPicker = mountNativePicker({
        options: [],
        autoFocus: true,
      });
      disposables.add(() => {
        contentPicker?.destroy();
        contentPicker = null;
      });
      content.appendChild(contentPicker.element);
      renderContent();
    },
  });

  disposables.add(() => {
    activeDragCleanup?.();
    activeDragCleanup = null;
    for (const btn of rowButtons) btn.destroy();
    rowButtons.length = 0;
    contentPicker?.destroy();
    contentPicker = null;
    popover.destroy();
    triggerEl.remove();
  });

  disposables.add(
    effect(() => {
      options.activeSort.get();
      options.result.get();
      if (open) renderContent();
    }).dispose,
  );

  const setOpen = (nextOpen: boolean) => {
    open = nextOpen;
    popover.setOpen(nextOpen);
  };

  return {
    element: triggerEl,
    disposables,
    setOpen,
    destroy() {
      if (disposed) return;
      disposed = true;
      disposables.dispose();
    },
  };
}

export {
  mountGroupPopover,
  type NativeGroupPopoverHandle,
  type NativeGroupPopoverOptions,
} from "./groupPopover";
