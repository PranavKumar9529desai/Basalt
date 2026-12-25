/**
 * Native Vanilla TS + Signal Bases Group popover (ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import { mountVanillaPopover } from "@workspace/ui/components/ui/vanilla-primitive";
import {
  DisposableStore,
  effect,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import { catalogPickerOptions, formatPropertyLabel } from "../../lib/table";
import type { BaseResult, ExtendedBaseConfigPatch } from "../../types";
import { mountNativePicker, type NativePickerHandle } from "./picker";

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
  let contentPicker: NativePickerHandle | null = null;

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

  const updateLabel = () => {
    const group = options.result.get()?.view_state.group_by ?? null;
    countEl.textContent = group
      ? `(${formatPropertyLabel(group.property, options.result.get())})`
      : "";
  };
  updateLabel();
  disposables.add(
    effect(() => {
      options.result.get();
      updateLabel();
    }).dispose,
  );

  const run = (change: ExtendedBaseConfigPatch) => {
    void options.patch(change).catch((err: unknown) =>
      options.onNotice(String(err)),
    );
  };

  const renderContent = () => {
    if (!contentPicker || disposed) return;
    const result = options.result.get();
    const group = result?.view_state.group_by ?? null;
    contentPicker.update({
      options: catalogPickerOptions(result),
      selectedId: group?.property,
      searchLabel: "Group properties",
      searchPlaceholder: "Group by…",
      listLabel: "Group properties",
      onSelect: (opt) => {
        const nextDir =
          group?.property === opt.id && group.direction === "asc"
            ? "desc"
            : "asc";
        run({ group_by: { property: opt.id, direction: nextDir } });
        setOpen(false);
      },
      footerActions: group
        ? [
            {
              id: "clear-group",
              label: "Clear grouping",
              icon: "close" as const,
              onSelect: () => {
                run({ group_by: null });
                setOpen(false);
              },
            },
          ]
        : undefined,
      onEscape: () => setOpen(false),
    });
  };

  const popover = mountVanillaPopover({
    triggerEl,
    open,
    align: "end",
    container: options.container,
    contentAttributes: { "data-bases-group-popover": "" },
    className:
      "z-50 min-w-[240px] max-w-[calc(100vw-24px)] rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-0 shadow-[var(--sat-shadow-lg)] outline-hidden",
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

  const setOpen = (nextOpen: boolean) => {
    open = nextOpen;
    popover.setOpen(nextOpen);
  };

  disposables.add(() => {
    contentPicker?.destroy();
    contentPicker = null;
    popover.destroy();
    triggerEl.remove();
  });

  disposables.add(
    effect(() => {
      options.result.get();
      if (open) renderContent();
    }).dispose,
  );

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
