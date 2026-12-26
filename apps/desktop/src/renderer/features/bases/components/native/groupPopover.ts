/**
 * Native Vanilla TS + Signal Bases Group popover (ADR-0151): Obsidian-style
 * `Group by` row with a searchable property selector, direction toggle, and
 * remove action.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DisposableStore,
  effect,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import { catalogPickerOptions, formatPropertyLabel } from "../../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import { mountNativePicker, type NativePickerHandle } from "./picker";

type GroupBy = NonNullable<BaseResult["view_state"]["group_by"]>;

export interface NativeGroupPopoverOptions {
  readonly result: ReadonlySignal<BaseResult | null>;
  readonly patch: (change: ExtendedBaseConfigPatch) => Promise<void>;
  readonly onNotice: (message: string) => void;
  readonly container?: HTMLElement;
}

export interface NativeGroupPopoverHandle {
  readonly element: HTMLElement;
  readonly disposables: DisposableStore;
  setOpen(open: boolean): void;
  destroy(): void;
}

export function mountGroupPopover(
  options: NativeGroupPopoverOptions,
): NativeGroupPopoverHandle {
  const disposables = new DisposableStore();
  let open = false;
  let disposed = false;
  let contentStore: DisposableStore | null = null;
  let propertyLabelEl: HTMLSpanElement | null = null;
  let directionBtn: ReturnType<typeof mountVanillaButton> | null = null;
  let removeBtn: ReturnType<typeof mountVanillaButton> | null = null;
  let optimisticGroup: GroupBy | null | undefined;
  let pendingPatches = 0;

  const result = () => options.result.get();
  const currentGroup = (): GroupBy | null =>
    optimisticGroup !== undefined
      ? optimisticGroup
      : (result()?.view_state.group_by ?? null);

  const triggerEl = document.createElement("button");
  triggerEl.type = "button";
  triggerEl.className =
    "inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]";
  const triggerIcon = createIconSvg("layers", { size: 13 });
  if (triggerIcon) triggerEl.appendChild(triggerIcon);
  const triggerLabel = document.createElement("span");
  triggerLabel.textContent = "Group";
  triggerEl.appendChild(triggerLabel);
  const countEl = document.createElement("span");
  countEl.className = "sat-type-micro text-[var(--sat-text-muted)]";
  triggerEl.appendChild(countEl);

  const syncUi = () => {
    const group = currentGroup();
    countEl.textContent = group
      ? `(${formatPropertyLabel(group.property, result())})`
      : "";
    if (propertyLabelEl) {
      propertyLabelEl.textContent = group
        ? formatPropertyLabel(group.property, result())
        : "Property";
      propertyLabelEl.className = group
        ? "min-w-0 flex-1 truncate text-left"
        : "min-w-0 flex-1 truncate text-left text-[var(--sat-text-muted)]";
    }
    if (directionBtn) {
      const direction = group?.direction ?? "asc";
      directionBtn.update({
        disabled: !group,
        ariaLabel: `Group direction (currently ${direction === "asc" ? "ascending" : "descending"})`,
      });
      directionBtn.element.replaceChildren();
      const arrow = createIconSvg(direction === "asc" ? "arrow-up" : "arrow-down", {
        size: 11,
      });
      if (arrow) directionBtn.element.appendChild(arrow);
      const text = document.createElement("span");
      text.textContent = direction === "asc" ? "Asc" : "Desc";
      directionBtn.element.appendChild(text);
    }
    removeBtn?.update({ disabled: !group });
  };

  const run = (change: ExtendedBaseConfigPatch, next: GroupBy | null) => {
    optimisticGroup = next;
    pendingPatches += 1;
    syncUi();
    void options
      .patch(change)
      .catch((err: unknown) => {
        if (pendingPatches === 1) {
          optimisticGroup = undefined;
          syncUi();
        }
        options.onNotice(String(err));
      })
      .finally(() => {
        pendingPatches -= 1;
        if (pendingPatches === 0) {
          optimisticGroup = undefined;
          syncUi();
        }
      });
  };

  const buildContent = (content: HTMLDivElement) => {
    contentStore?.dispose();
    const store = new DisposableStore();
    contentStore = store;
    content.replaceChildren();
    propertyLabelEl = null;
    directionBtn = null;
    removeBtn = null;

    const root = document.createElement("div");
    root.className = "flex min-w-[260px] flex-col gap-1.5 p-2";
    root.setAttribute("data-bases-group-panel", "");
    const heading = document.createElement("div");
    heading.className =
      "px-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]";
    heading.textContent = "Group by";
    root.appendChild(heading);

    const row = document.createElement("div");
    row.className = "flex items-center gap-1";

    const propertyBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Group by property",
      className:
        "flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-between gap-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] disabled:cursor-default disabled:opacity-60",
      attributes: { "data-bases-group-property": "" },
    });
    propertyLabelEl = document.createElement("span");
    propertyLabelEl.textContent = "Property";
    propertyBtn.element.appendChild(propertyLabelEl);
    const chevron = createIconSvg("chevron-down", { size: 12 });
    if (chevron) propertyBtn.element.appendChild(chevron);
    store.add(() => propertyBtn.destroy());

    let picker: NativePickerHandle | null = null;
    const pickerPopover = mountVanillaPopover({
      triggerEl: propertyBtn.element,
      align: "start",
      container: options.container,
      className:
        "z-50 w-64 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
      contentAttributes: { "data-bases-group-property-picker": "" },
      onContentChange: (contentEl) => {
        picker?.destroy();
        picker = null;
        if (!contentEl) return;
        const group = currentGroup();
        picker = mountNativePicker({
          options: catalogPickerOptions(result()).filter(
            (option) => option.id !== "file.file",
          ),
          selectedId: group?.property,
          searchPlaceholder: "Find property…",
          searchLabel: "Group by property",
          listLabel: "Group properties",
          onSelect: (option) => {
            pickerPopover.setOpen(false);
            const next: GroupBy = {
              property: option.id,
              direction: group?.direction ?? "asc",
            };
            run({ group_by: next }, next);
          },
          onEscape: () => pickerPopover.setOpen(false),
        });
        contentEl.appendChild(picker.element);
      },
    });
    store.add(() => {
      picker?.destroy();
      picker = null;
      pickerPopover.destroy();
    });

    const dirBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Group direction (currently ascending)",
      className:
        "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)] disabled:cursor-default disabled:opacity-40",
      attributes: { "data-bases-group-direction": "" },
      onClick: () => {
        const group = currentGroup();
        if (!group) return;
        const next: GroupBy = {
          ...group,
          direction: group.direction === "asc" ? "desc" : "asc",
        };
        run({ group_by: next }, next);
      },
    });
    directionBtn = dirBtn;
    store.add(() => dirBtn.destroy());

    const rmBtn = mountVanillaButton({
      type: "button",
      ariaLabel: "Remove grouping",
      className:
        "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[var(--sat-radius-sm)] text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)] disabled:cursor-default disabled:opacity-40",
      attributes: { "data-bases-group-remove": "" },
      onClick: () => {
        if (!currentGroup()) return;
        run({ group_by: null }, null);
      },
    });
    removeBtn = rmBtn;
    const trash =
      createIconSvg("trash", { size: 13 }) ??
      createIconSvg("close", { size: 13 });
    if (trash) rmBtn.element.appendChild(trash);
    store.add(() => rmBtn.destroy());

    row.append(propertyBtn.element, dirBtn.element, rmBtn.element);
    root.appendChild(row);
    content.appendChild(root);
  };

  const popover = mountVanillaPopover({
    triggerEl,
    open,
    align: "end",
    container: options.container,
    contentAttributes: { "data-bases-group-popover": "" },
    className:
      "z-50 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (nextOpen) => {
      if (nextOpen === open) return;
      setOpen(nextOpen);
    },
    onContentChange: (content) => {
      if (!content) {
        contentStore?.dispose();
        contentStore = null;
        propertyLabelEl = null;
        directionBtn = null;
        removeBtn = null;
        return;
      }
      buildContent(content);
      syncUi();
    },
  });

  const setOpen = (nextOpen: boolean) => {
    open = nextOpen;
    popover.setOpen(nextOpen);
  };

  disposables.add(() => {
    contentStore?.dispose();
    contentStore = null;
    popover.destroy();
    triggerEl.remove();
  });

  disposables.add(
    effect(() => {
      result();
      syncUi();
    }).dispose,
  );

  syncUi();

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
