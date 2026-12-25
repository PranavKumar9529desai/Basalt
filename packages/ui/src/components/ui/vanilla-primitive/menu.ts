/**
 * Vanilla DOM mount for the UI SDK menu primitive: trigger/content/item/
 * separator slots with lazy portal presence, keyboard navigation, Escape
 * dismissal, dynamic item reconciliation, and full agent-surface parity.
 * All private renderer imports travel through `renderer-adapter`.
 */
import type { PrimitiveInstance } from "@ui-sdk/core";
import { menu as menuPrimitive } from "@ui-sdk/core/menu";
import { present } from "./renderer-adapter";
import {
  controlId,
  mergeAttributes,
  mountSlot,
  type AnyState,
  type MountedSlot,
  type VanillaAttributes,
} from "./shared";

export type VanillaMenuSide = "top" | "bottom" | "left" | "right" | "start" | "end";
export type VanillaMenuAlign = "start" | "center" | "end";

export interface VanillaMenuItemEntry {
  readonly kind?: "item";
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
  readonly destructive?: boolean;
  readonly shortcut?: string;
  readonly closeOnSelect?: boolean;
  readonly className?: string;
  readonly icon?: SVGElement | HTMLElement | null;
  readonly trailingIcon?: SVGElement | HTMLElement | null;
  readonly onSelect?: (event: Event) => unknown;
}

export interface VanillaMenuSeparatorEntry {
  readonly kind: "separator";
  readonly id?: string;
  readonly className?: string;
}

export type VanillaMenuEntry = VanillaMenuItemEntry | VanillaMenuSeparatorEntry;

export interface VanillaMenuOptions {
  readonly id?: string;
  readonly open?: boolean;
  readonly defaultOpen?: boolean;
  readonly modal?: boolean | "pointer";
  readonly triggerEl?: HTMLElement;
  readonly triggerAttributes?: VanillaAttributes;
  readonly triggerClassName?: string;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly contentAttributes?: VanillaAttributes;
  readonly itemClassName?: string;
  readonly separatorClassName?: string;
  readonly side?: VanillaMenuSide;
  readonly align?: VanillaMenuAlign;
  readonly sideOffset?: number;
  readonly alignOffset?: number;
  readonly collisionPadding?: number;
  readonly anchor?: string;
  readonly container?: HTMLElement;
  readonly items: readonly VanillaMenuEntry[];
  readonly onAction?: (value: string, details: unknown) => unknown;
  readonly onOpenChange?: (open: boolean, details: unknown) => void;
  readonly onOpenChangeComplete?: (open: boolean) => void;
}

export interface VanillaMenu {
  readonly instance: PrimitiveInstance;
  readonly trigger: HTMLElement | null;
  readonly content: HTMLDivElement | null;
  setOpen(open: boolean): void;
  update(next: Partial<VanillaMenuOptions>): void;
  destroy(): void;
}

const DEFAULT_CONTENT_CLASS =
  "z-50 min-w-40 max-w-[min(20rem,calc(100vw-1.5rem))] max-h-[min(var(--available-height),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden select-none";

const DEFAULT_ITEM_CLASS =
  "relative flex w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1.5 text-left sat-type-compact text-[var(--sat-text-primary)] outline-none select-none data-[highlighted]:bg-[var(--sat-surface-3)] data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[destructive]:text-[var(--sat-state-danger)]";

const DEFAULT_SEPARATOR_CLASS =
  "my-1 h-px bg-[var(--sat-layout-divider)]";

function buildMenuOptions(
  getCurrent: () => VanillaMenuOptions,
  id: string,
) {
  const current = getCurrent();
  return {
    id,
    open: current.open,
    defaultOpen: current.defaultOpen,
    modal: current.modal ?? "pointer",
    onAction: (value: string, details: unknown) =>
      getCurrent().onAction?.(value, details),
    onOpenChange: (open: boolean, details: unknown) => {
      getCurrent().onOpenChange?.(open, details);
    },
    onOpenChangeComplete: (open: boolean) => {
      getCurrent().onOpenChangeComplete?.(open);
    },
  };
}

function buildItemContent(
  el: HTMLDivElement,
  entry: VanillaMenuItemEntry,
): void {
  el.replaceChildren();
  if (entry.icon) {
    el.appendChild(entry.icon);
  }
  const label = document.createElement("span");
  label.className = "min-w-0 flex-1 truncate";
  label.textContent = entry.label;
  el.appendChild(label);
  if (entry.trailingIcon) {
    el.appendChild(entry.trailingIcon);
  }
}

export function mountVanillaMenu(options: VanillaMenuOptions): VanillaMenu {
  let current: VanillaMenuOptions = { ...options, items: [...options.items] };
  const instance = menuPrimitive(
    buildMenuOptions(() => current, controlId("menu", current.id)),
  );

  const ownsTrigger = !current.triggerEl;
  const triggerEl: HTMLElement = current.triggerEl ?? document.createElement("button");
  const triggerMounted: MountedSlot = mountSlot(
    instance,
    "trigger",
    {},
    triggerEl,
    () =>
      mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(
          current.triggerClassName ? { className: current.triggerClassName } : undefined,
          current.triggerAttributes,
        ),
      ),
  );

  let contentEl: HTMLDivElement | null = null;
  let contentMounted: MountedSlot | null = null;
  interface MenuEntryRecord {
    readonly key: string;
    el: HTMLDivElement;
    mount: MountedSlot;
    entry: VanillaMenuEntry;
  }
  const entryRecords = new Map<string, MenuEntryRecord>();

  const entryKey = (entry: VanillaMenuEntry, index: number): string =>
    entry.kind === "separator"
      ? `sep:${entry.id ?? index}`
      : `item:${entry.value}`;

  const teardownEntries = () => {
    for (const rec of entryRecords.values()) {
      rec.mount.destroy();
      rec.el.remove();
    }
    entryRecords.clear();
  };

  const renderEntries = () => {
    if (!contentEl) return;
    const seen = new Set<string>();
    const ordered: MenuEntryRecord[] = [];
    for (let i = 0; i < current.items.length; i += 1) {
      const entry = current.items[i]!;
      const key = entryKey(entry, i);
      seen.add(key);
      let rec = entryRecords.get(key);
      if (entry.kind === "separator") {
        if (!rec) {
          const sep = document.createElement("div");
          const sepMount = mountSlot(
            instance,
            "separator",
            {},
            sep,
            () => ({
              className:
                (rec?.entry.kind === "separator" ? rec.entry.className : undefined) ??
                current.separatorClassName ??
                DEFAULT_SEPARATOR_CLASS,
            }),
          );
          rec = { key, el: sep, mount: sepMount, entry };
          entryRecords.set(key, rec);
        } else {
          rec.entry = entry;
          rec.mount.sync();
        }
        ordered.push(rec);
        continue;
      }

      if (!rec || rec.entry.kind === "separator") {
        if (rec) {
          rec.mount.destroy();
          rec.el.remove();
        }
        const itemEl = document.createElement("div");
        buildItemContent(itemEl, entry);
        const itemProps: Record<string, unknown> = {
          value: entry.value,
          label: entry.label,
          disabled: entry.disabled,
          destructive: entry.destructive,
          shortcut: entry.shortcut,
          closeOnSelect: entry.closeOnSelect,
          onSelect: entry.onSelect,
        };
        const itemMount = mountSlot(
          instance,
          "item",
          itemProps,
          itemEl,
          () => ({
            className: entry.className ?? current.itemClassName ?? DEFAULT_ITEM_CLASS,
          }),
        );
        rec = { key, el: itemEl, mount: itemMount, entry };
        entryRecords.set(key, rec);
      } else {
        const prev = rec.entry;
        const propsChanged =
          prev.disabled !== entry.disabled ||
          prev.destructive !== entry.destructive ||
          prev.label !== entry.label ||
          prev.shortcut !== entry.shortcut ||
          prev.closeOnSelect !== entry.closeOnSelect ||
          prev.onSelect !== entry.onSelect;
        rec.entry = entry;
        buildItemContent(rec.el, entry);
        if (propsChanged) {
          rec.mount.destroy();
          const itemProps: Record<string, unknown> = {
            value: entry.value,
            label: entry.label,
            disabled: entry.disabled,
            destructive: entry.destructive,
            shortcut: entry.shortcut,
            closeOnSelect: entry.closeOnSelect,
            onSelect: entry.onSelect,
          };
          rec.mount = mountSlot(
            instance,
            "item",
            itemProps,
            rec.el,
            () => ({
              className: entry.className ?? current.itemClassName ?? DEFAULT_ITEM_CLASS,
            }),
          );
        } else {
          rec.mount.sync();
        }
      }
      ordered.push(rec);
    }

    for (const [key, rec] of entryRecords) {
      if (seen.has(key)) continue;
      entryRecords.delete(key);
      rec.mount.destroy();
      rec.el.remove();
    }

    let cursor = contentEl.firstChild;
    for (const rec of ordered) {
      if (rec.el === cursor) {
        cursor = cursor.nextSibling;
      } else {
        contentEl.insertBefore(rec.el, cursor);
      }
    }
  };

  const teardownContent = () => {
    teardownEntries();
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
      ...(current.anchor ? { anchor: current.anchor } : {}),
    };
    const contentPart = instance.part("content", contentProps);
    const shouldShow = present(contentPart, contentProps, state);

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
            { className: current.className ?? DEFAULT_CONTENT_CLASS },
            current.contentAttributes,
          ),
      );
      renderEntries();
    } else if (shouldShow && contentMounted) {
      contentMounted.sync();
    } else if (!shouldShow && contentEl) {
      teardownContent();
    }
  };

  const unsubscribe = instance.subscribe(syncPresence);
  syncPresence();

  return {
    instance,
    get trigger() {
      return triggerEl;
    },
    get content() {
      return contentEl;
    },
    setOpen(open: boolean) {
      current = { ...current, open };
      instance.setOptions(buildMenuOptions(() => current, instance.id));
    },
    update(next) {
      const itemsChanged = next.items !== undefined;
      current = {
        ...current,
        ...next,
        items: next.items !== undefined ? [...next.items] : current.items,
      };
      instance.setOptions(buildMenuOptions(() => current, instance.id));
      triggerMounted.sync();
      syncPresence();
      if (itemsChanged && contentEl) {
        renderEntries();
      }
    },
    destroy() {
      unsubscribe();
      teardownContent();
      triggerMounted.destroy();
      if (ownsTrigger) triggerEl.remove();
      instance.destroy();
    },
  };
}
