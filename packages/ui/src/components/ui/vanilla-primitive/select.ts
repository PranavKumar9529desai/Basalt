/**
 * Vanilla DOM mount for the UI SDK select primitive: trigger, value, lazy
 * portal content, listbox items with indicator checkmarks, dynamic item
 * reconciliation, keyboard navigation, Escape dismissal, and full
 * agent-surface parity. All private renderer imports travel through
 * `renderer-adapter`.
 */
import type { PrimitiveInstance } from "@ui-sdk/core";
import { select as selectPrimitive } from "@ui-sdk/core/select";
import { createIconSvg } from "@workspace/icons";
import { present } from "./renderer-adapter";
import {
  controlId,
  mergeAttributes,
  mountSlot,
  type AnyState,
  type MountedSlot,
  type VanillaAttributes,
} from "./shared";
import type { VanillaMenuAlign, VanillaMenuSide } from "./menu";

export interface VanillaSelectItem {
  readonly value: string;
  readonly label: string;
  readonly keywords?: readonly string[];
  readonly disabled?: boolean;
  readonly className?: string;
}

export interface VanillaSelectOptions {
  readonly id?: string;
  readonly value?: string | null;
  readonly defaultValue?: string | null;
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly required?: boolean;
  readonly loop?: boolean;
  readonly modal?: boolean | "pointer";
  readonly ariaLabel?: string;
  readonly ariaLabelledBy?: string;
  readonly triggerClassName?: string;
  readonly triggerAttributes?: VanillaAttributes;
  readonly contentClassName?: string;
  readonly contentAttributes?: VanillaAttributes;
  readonly itemClassName?: string;
  readonly chevron?: boolean;
  readonly side?: VanillaMenuSide;
  readonly align?: VanillaMenuAlign;
  readonly sideOffset?: number;
  readonly alignOffset?: number;
  readonly collisionPadding?: number;
  readonly container?: HTMLElement;
  readonly items: readonly VanillaSelectItem[];
  readonly onValueChange?: (value: string | null, details: unknown) => void;
  readonly onOpenChange?: (open: boolean, details: unknown) => void;
}

export interface VanillaSelect {
  readonly instance: PrimitiveInstance;
  readonly trigger: HTMLButtonElement;
  readonly valueEl: HTMLSpanElement;
  readonly content: HTMLDivElement | null;
  setOpen(open: boolean): void;
  update(next: Partial<VanillaSelectOptions>): void;
  destroy(): void;
}

const DEFAULT_TRIGGER_CLASS =
  "flex h-[30px] min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_5%,var(--sat-surface-1))] focus:ring-[length:var(--sat-focus-width)] focus:ring-[var(--sat-control-focus-ring)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

const DEFAULT_CONTENT_CLASS =
  "z-50 min-w-[var(--anchor-width,8rem)] max-h-[min(var(--available-height,18rem),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";

const DEFAULT_ITEM_CLASS =
  "flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2 py-1.5 sat-type-compact text-[var(--sat-text-secondary)] outline-hidden select-none data-[highlighted]:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] data-[highlighted]:text-[var(--sat-text-primary)] data-[selected]:text-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

function toListData(items: readonly VanillaSelectItem[]) {
  return items.map((item) => ({
    value: item.value,
    label: item.label,
    keywords: item.keywords ? [...item.keywords] : undefined,
    disabled: item.disabled,
  }));
}

function buildSelectOptions(
  getCurrent: () => VanillaSelectOptions,
  id: string,
) {
  const current = getCurrent();
  return {
    id,
    value: current.value,
    defaultValue: current.defaultValue,
    open: current.open,
    defaultOpen: current.defaultOpen,
    placeholder: current.placeholder,
    disabled: current.disabled,
    readOnly: current.readOnly,
    required: current.required,
    loop: current.loop,
    modal: current.modal ?? "pointer",
    items: toListData(current.items),
    onValueChange: (value: string | null, details: unknown) => {
      getCurrent().onValueChange?.(value, details);
    },
    onOpenChange: (open: boolean, details: unknown) => {
      getCurrent().onOpenChange?.(open, details);
    },
  };
}

export function mountVanillaSelect(
  options: VanillaSelectOptions,
): VanillaSelect {
  let current: VanillaSelectOptions = {
    ...options,
    items: [...options.items],
  };
  const instance = selectPrimitive(
    buildSelectOptions(() => current, controlId("select", current.id)),
  );

  const triggerEl = document.createElement("button");
  const valueEl = document.createElement("span");
  valueEl.className = "min-w-0 flex-1 truncate text-left";
  triggerEl.appendChild(valueEl);

  const showChevron = current.chevron ?? true;
  if (showChevron) {
    const chevron = createIconSvg("chevron-down", {
      size: 12,
      className: "shrink-0 text-[var(--sat-text-muted)]",
    });
    if (chevron) triggerEl.appendChild(chevron);
  }

  const triggerMounted: MountedSlot = mountSlot(
    instance,
    "trigger",
    { named: Boolean(current.ariaLabel || current.ariaLabelledBy) },
    triggerEl,
    () => {
      const labelAttrs: VanillaAttributes = {};
      if (current.ariaLabel) labelAttrs["aria-label"] = current.ariaLabel;
      if (current.ariaLabelledBy) {
        labelAttrs["aria-labelledby"] = current.ariaLabelledBy;
      }
      return mergeAttributes(
        labelAttrs,
        mergeAttributes(
          {
            className: current.triggerClassName
              ? `inline-flex items-center justify-between gap-1.5 ${current.triggerClassName}`
              : DEFAULT_TRIGGER_CLASS,
          },
          current.triggerAttributes,
        ),
      );
    },
  );

  const syncValueText = (state: AnyState) => {
    const selectedValue = state.value;
    if (selectedValue === null || selectedValue === undefined || selectedValue === "") {
      valueEl.textContent = current.placeholder ?? "";
      return;
    }
    const found = current.items.find((item) => item.value === selectedValue);
    valueEl.textContent = found ? found.label : String(selectedValue);
  };

  const valueMounted: MountedSlot = mountSlot(
    instance,
    "value",
    { placeholder: current.placeholder },
    valueEl,
    () => ({ className: "min-w-0 flex-1 truncate text-left" }),
    syncValueText,
  );
  syncValueText(instance.get() as AnyState);

  let contentEl: HTMLDivElement | null = null;
  let contentMounted: MountedSlot | null = null;

  interface SelectItemRecord {
    readonly value: string;
    item: VanillaSelectItem;
    el: HTMLDivElement;
    textEl: HTMLSpanElement;
    indicatorEl: HTMLSpanElement;
    itemMount: MountedSlot;
    textMount: MountedSlot;
    indicatorMount: MountedSlot;
  }
  const records = new Map<string, SelectItemRecord>();

  const destroyRecord = (record: SelectItemRecord) => {
    record.indicatorMount.destroy();
    record.textMount.destroy();
    record.itemMount.destroy();
    record.el.remove();
  };

  const teardownItems = () => {
    for (const record of records.values()) destroyRecord(record);
    records.clear();
  };

  const mountItemRecord = (item: VanillaSelectItem): SelectItemRecord => {
    const el = document.createElement("div");
    const textEl = document.createElement("span");
    textEl.className = "min-w-0 flex-1 truncate";
    textEl.textContent = item.label;
    const indicatorEl = document.createElement("span");
    indicatorEl.className = "shrink-0";
    const checkIcon = createIconSvg("check", { size: 12 });
    if (checkIcon) indicatorEl.appendChild(checkIcon);
    el.append(textEl, indicatorEl);

    const itemProps: Record<string, unknown> = {
      value: item.value,
      label: item.label,
      disabled: item.disabled,
    };
    const itemMount = mountSlot(instance, "item", itemProps, el, () => ({
      className: item.className ?? current.itemClassName ?? DEFAULT_ITEM_CLASS,
    }));
    const textMount = mountSlot(instance, "item-text", {}, textEl, () => ({
      className: "min-w-0 flex-1 truncate",
    }));
    const indicatorMount = mountSlot(
      instance,
      "item-indicator",
      { keepMounted: true },
      indicatorEl,
      ( ) => ({ className: "shrink-0" }),
      (state) => {
        const selected = state.value === item.value;
        indicatorEl.style.visibility = selected ? "visible" : "hidden";
      },
    );
    indicatorEl.style.visibility =
      (instance.get() as AnyState).value === item.value ? "visible" : "hidden";

    return {
      value: item.value,
      item,
      el,
      textEl,
      indicatorEl,
      itemMount,
      textMount,
      indicatorMount,
    };
  };

  const renderItems = () => {
    if (!contentEl) return;
    const seen = new Set<string>();
    const ordered: SelectItemRecord[] = [];
    for (const item of current.items) {
      if (seen.has(item.value)) continue;
      seen.add(item.value);
      let record = records.get(item.value);
      if (!record) {
        record = mountItemRecord(item);
        records.set(item.value, record);
      } else {
        const prev = record.item;
        const propsChanged =
          prev.disabled !== item.disabled || prev.label !== item.label;
        record.item = item;
        if (prev.label !== item.label) record.textEl.textContent = item.label;
        if (propsChanged) {
          record.indicatorMount.destroy();
          record.textMount.destroy();
          record.itemMount.destroy();
          const itemProps: Record<string, unknown> = {
            value: item.value,
            label: item.label,
            disabled: item.disabled,
          };
          record.itemMount = mountSlot(
            instance,
            "item",
            itemProps,
            record.el,
            () => ({
              className:
                item.className ?? current.itemClassName ?? DEFAULT_ITEM_CLASS,
            }),
          );
          record.textMount = mountSlot(
            instance,
            "item-text",
            {},
            record.textEl,
            () => ({ className: "min-w-0 flex-1 truncate" }),
          );
          record.indicatorMount = mountSlot(
            instance,
            "item-indicator",
            { keepMounted: true },
            record.indicatorEl,
            () => ({ className: "shrink-0" }),
            (state) => {
              record!.indicatorEl.style.visibility =
                state.value === item.value ? "visible" : "hidden";
            },
          );
        } else {
          record.itemMount.sync();
          record.textMount.sync();
          record.indicatorMount.sync();
        }
      }
      ordered.push(record);
    }
    for (const [value, record] of records) {
      if (seen.has(value)) continue;
      records.delete(value);
      destroyRecord(record);
    }
    let cursor = contentEl.firstChild;
    for (const record of ordered) {
      if (record.el === cursor) {
        cursor = cursor.nextSibling;
      } else {
        contentEl.insertBefore(record.el, cursor);
      }
    }
  };

  const teardownContent = () => {
    teardownItems();
    contentMounted?.destroy();
    contentMounted = null;
    contentEl?.remove();
    contentEl = null;
  };

  const syncPresence = () => {
    const state = instance.get() as AnyState;
    const contentProps: Record<string, unknown> = {
      side: current.side ?? "bottom",
      align: current.align ?? "start",
      sideOffset: current.sideOffset ?? 4,
      alignOffset: current.alignOffset ?? 0,
      collisionPadding: current.collisionPadding ?? 12,
    };
    const contentPart = instance.part("content", contentProps);
    const shouldShow =
      Boolean(state.open) && present(contentPart, contentProps, state);

    if (shouldShow && !contentEl) {
      contentEl = document.createElement("div");
      (current.container ?? document.body).appendChild(contentEl);
      contentMounted = mountSlot(
        instance,
        "content",
        contentProps,
        contentEl,
        () =>
          mergeAttributes(
            { className: current.contentClassName ?? DEFAULT_CONTENT_CLASS },
            current.contentAttributes,
          ),
      );
      renderItems();
    } else if (shouldShow && contentMounted) {
      contentMounted.sync();
      for (const record of records.values()) {
        record.indicatorEl.style.visibility =
          state.value === record.value ? "visible" : "hidden";
      }
    } else if (!shouldShow && contentEl) {
      teardownContent();
    }
  };

  const unsubscribe = instance.subscribe(syncPresence);
  syncPresence();

  return {
    instance,
    trigger: triggerEl,
    valueEl,
    get content() {
      return contentEl;
    },
    setOpen(open: boolean) {
      current = { ...current, open };
      instance.setOptions(buildSelectOptions(() => current, instance.id));
    },
    update(next) {
      const itemsChanged = next.items !== undefined;
      current = {
        ...current,
        ...next,
        items: next.items !== undefined ? [...next.items] : current.items,
      };
      instance.setOptions(buildSelectOptions(() => current, instance.id));
      triggerMounted.sync();
      valueMounted.sync();
      syncValueText(instance.get() as AnyState);
      syncPresence();
      if (itemsChanged && contentEl) {
        renderItems();
      }
    },
    destroy() {
      unsubscribe();
      teardownContent();
      valueMounted.destroy();
      triggerMounted.destroy();
      instance.destroy();
    },
  };
}
