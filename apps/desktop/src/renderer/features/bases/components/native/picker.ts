/**
 * Native Vanilla TS searchable picker for Bases toolbar popovers
 * (ADR-0151): single/multi selection, search, create-on-miss, drill-down,
 * footer actions, and active-item drag reorder over vanilla-primitive
 * buttons and input.
 */
import { createIconSvg } from "@workspace/icons";
import type { IconName } from "@workspace/ui/components/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore } from "@workspace/utils/pure";
import { bindInputChangeFallback } from "./inputBridge";
import { beginPickerReorder } from "./pickerReorder";

export interface NativePickerOption {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly keywords?: string;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly hasSubView?: boolean;
  readonly selected?: boolean;
  readonly trailingText?: string;
  readonly trailingDirection?: "asc" | "desc";
}

export interface NativePickerFooterAction {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly destructive?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

export interface NativePickerOptions {
  readonly options: readonly NativePickerOption[];
  readonly mode?: "single" | "multi";
  readonly selectedId?: string;
  readonly selectedIds?: readonly string[];
  readonly onSelect?: (option: NativePickerOption) => void;
  readonly onToggle?: (
    option: NativePickerOption,
    nextSelected: boolean,
  ) => void;
  readonly closeOnSelect?: boolean;
  readonly onClose?: () => void;
  readonly onCreate?: (query: string) => void;
  readonly createLabel?: (query: string) => string;
  readonly activeItems?: readonly NativePickerOption[];
  readonly activeLabel?: string;
  readonly inactiveLabel?: string;
  readonly onReorderActive?: (ids: readonly string[]) => void;
  readonly beforeList?: () => HTMLElement | null;
  readonly onDrillDown?: (option: NativePickerOption) => void;
  readonly footerActions?: readonly NativePickerFooterAction[];
  readonly emptyMessage?: string;
  readonly searchPlaceholder?: string;
  readonly searchLabel?: string;
  readonly listLabel?: string;
  readonly filterThreshold?: number;
  readonly autoFocus?: boolean;
  readonly onEscape?: () => void;
  readonly className?: string;
}

export interface NativePickerHandle {
  readonly element: HTMLDivElement;
  readonly inputEl: HTMLInputElement | null;
  readonly disposables: DisposableStore;
  update(next: NativePickerOptions): void;
  destroy(): void;
}

function matchesQuery(option: NativePickerOption, normalized: string): boolean {
  if (!normalized) return true;
  const haystack = option.keywords
    ? `${option.label} ${option.keywords}`.toLowerCase()
    : option.label.toLowerCase();
  return haystack.includes(normalized);
}

function selectedFor(
  option: NativePickerOption,
  current: NativePickerOptions,
): boolean {
  const selected = new Set(current.selectedIds ?? []);
  if (current.mode === "multi") return selected.has(option.id);
  return option.id === current.selectedId || option.selected === true;
}

export function mountNativePicker(
  options: NativePickerOptions,
): NativePickerHandle {
  const disposables = new DisposableStore();
  let current: NativePickerOptions = { ...options };
  let query = "";
  let disposed = false;
  const rowButtons: Array<{ destroy(): void }> = [];
  let rowStore = new DisposableStore();
  const dragCleanups = new Set<() => void>();

  const root = document.createElement("div");
  root.className = cn("flex flex-col", current.className);
  const searchWrap = document.createElement("div");
  searchWrap.className = "flex items-center gap-2 border-b border-[var(--sat-layout-border)] px-2.5 h-9";
  const searchIcon = createIconSvg("search", { size: 14, className: "shrink-0 text-[var(--sat-text-muted)]" });
  if (searchIcon) searchWrap.appendChild(searchIcon);
  const listEl = document.createElement("div");
  listEl.className = "max-h-96 overflow-y-auto px-1 py-1";
  searchWrap.hidden =
    (current.activeItems?.length ?? 0) + current.options.length === 0 &&
    !current.onCreate;

  let inputControl: ReturnType<typeof mountVanillaInput> | null = null;
  let inputEl: HTMLInputElement | null = null;

  const clearRows = () => {
    rowStore.dispose();
    rowStore = new DisposableStore();
    for (const b of rowButtons) b.destroy();
    rowButtons.length = 0;
    for (const cleanup of dragCleanups) cleanup();
    dragCleanups.clear();
    listEl.replaceChildren();
  };

  const activate = (option: NativePickerOption) => {
    if (option.disabled) return;
    if (current.mode === "multi") {
      const nextSelected = !selectedFor(option, current);
      current.onToggle?.(option, nextSelected);
      current.onSelect?.(option);
      if (current.closeOnSelect) current.onClose?.();
      return;
    }
    current.onSelect?.(option);
    if (current.closeOnSelect ?? true) current.onClose?.();
  };

  const renderOptionRow = (
    option: NativePickerOption,
    activeIndex?: number,
  ) => {
    const row = document.createElement("div");
    row.dataset.reflowKey = option.id;
    if (activeIndex !== undefined) {
      row.dataset.pickerActiveIndex = String(activeIndex);
    }
    row.className =
      "flex items-center gap-0.5 rounded-[var(--sat-radius-sm)]";

    if (current.onReorderActive && activeIndex !== undefined) {
      const grip = mountVanillaButton({
        type: "button",
        ariaLabel: `Reorder ${option.label}`,
        className:
          "h-7 w-5 shrink-0 cursor-grab px-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)] active:cursor-grabbing",
        attributes: { tabindex: -1 },
      });
      const gripIcon = createIconSvg("grip-vertical", { size: 12 });
      if (gripIcon) grip.element.appendChild(gripIcon);
      rowButtons.push(grip);
      rowStore.addEventListener(grip.element, "pointerdown", (event) => {
        beginActiveReorder(event as PointerEvent, activeIndex);
      });
      row.appendChild(grip.element);
    }

    const selected = selectedFor(option, current);
    const button = mountVanillaButton({
      type: "button",
      className: "flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-start gap-2 rounded-[var(--sat-radius-sm)] px-2 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
      attributes: {
        role: "option",
        "aria-selected": selected,
        ...(current.mode === "multi" ? { "aria-checked": selected } : {}),
        "data-picker-index": activeIndex ?? -1,
        disabled: option.disabled ?? false,
      },
      onClick: () => activate(option),
    });
    rowButtons.push(button);

    if (current.mode === "multi") {
      const box = document.createElement("span");
      box.setAttribute("aria-hidden", "true");
      box.className = cn(
        "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
        selected
          ? "border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)] text-[var(--sat-text-inverse)]"
          : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
      );
      if (selected) {
        const check = createIconSvg("check", { size: 12 });
        if (check) box.appendChild(check);
      }
      button.element.appendChild(box);
    }

    if (option.icon) {
      const icon = createIconSvg(option.icon, {
        size: 14,
        className: "shrink-0 text-[var(--sat-text-muted)]",
      });
      if (icon) button.element.appendChild(icon);
    }
    const label = document.createElement("span");
    label.className = "min-w-0 flex-1 truncate text-left";
    label.textContent = option.label;
    button.element.appendChild(label);

    if (option.trailingDirection) {
      const badge = document.createElement("span");
      badge.className =
        "inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--sat-surface-3)] px-2 py-0.5 sat-type-micro text-[var(--sat-text-primary)]";
      const arrow = createIconSvg(
        option.trailingDirection === "asc" ? "arrow-up" : "arrow-down",
        { size: 11 },
      );
      if (arrow) badge.appendChild(arrow);
      const text = document.createElement("span");
      text.textContent = option.trailingDirection === "asc" ? "Asc" : "Desc";
      badge.appendChild(text);
      button.element.appendChild(badge);
    } else if (option.trailingText) {
      const trailing = document.createElement("span");
      trailing.className =
        "shrink-0 sat-type-micro text-[var(--sat-text-muted)]";
      trailing.textContent = option.trailingText;
      button.element.appendChild(trailing);
    }

    if (current.mode === "single" && selected && !option.hasSubView) {
      const check = createIconSvg("check", {
        size: 14,
        className: "shrink-0 text-[var(--sat-accent-primary)]",
      });
      if (check) button.element.appendChild(check);
    }
    row.appendChild(button.element);

    if (option.hasSubView && current.onDrillDown) {
      const drill = mountVanillaButton({
        type: "button",
        ariaLabel: `Configure ${option.label}`,
        className:
          "h-7 w-6 shrink-0 px-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]",
        onClick: (event) => {
          event?.stopPropagation();
          current.onDrillDown?.(option);
        },
      });
      const chevron = createIconSvg("chevron-right", { size: 14 });
      if (chevron) drill.element.appendChild(chevron);
      rowButtons.push(drill);
      row.appendChild(drill.element);
    }
    return row;
  };

  const beginActiveReorder = (
    pointerDown: PointerEvent,
    fromIndex: number,
  ) => {
    if (!current.onReorderActive) return;
    const cleanup = beginPickerReorder({
      pointerDown,
      fromIndex,
      listEl,
      active: current.activeItems ?? [],
      onReorder: (ids, reordered) => {
        current = {
          ...current,
          activeItems: reordered as readonly NativePickerOption[],
        };
        current.onReorderActive?.(ids);
        renderBody();
      },
    });
    if (!cleanup) return;
    const wrapped = () => {
      cleanup();
      dragCleanups.delete(wrapped);
    };
    document.removeEventListener("pointerup", cleanup);
    document.removeEventListener("pointercancel", cleanup);
    document.addEventListener("pointerup", wrapped);
    document.addEventListener("pointercancel", wrapped);
    dragCleanups.add(wrapped);
  };

  const renderBody = () => {
    if (disposed) return;
    clearRows();
    const normalized = query.trim().toLowerCase();
    const active = current.activeItems ?? [];
    const filteredActive = active.filter((item) =>
      matchesQuery(item, normalized),
    );
    const filteredOptions = current.options.filter((item) =>
      matchesQuery(item, normalized),
    );

    const before = current.beforeList?.();
    if (before) {
      const wrap = document.createElement("div");
      wrap.className = "border-b border-[var(--sat-layout-border)] px-1.5 pb-1.5";
      wrap.appendChild(before);
      listEl.appendChild(wrap);
    }

    if (filteredActive.length > 0) {
      if (current.activeLabel) {
        const label = document.createElement("div");
        label.className =
          "px-2 pt-1 pb-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]";
        label.textContent = current.activeLabel;
        listEl.appendChild(label);
      }
      filteredActive.forEach((option, index) => {
        listEl.appendChild(
          renderOptionRow(
            option,
            current.onReorderActive && !normalized ? index : undefined,
          ),
        );
      });
    }

    if (filteredOptions.length > 0) {
      if (current.inactiveLabel && (active.length > 0 || current.activeLabel)) {
        const label = document.createElement("div");
        label.className =
          "px-2 pt-1 pb-0.5 sat-type-label font-medium text-[var(--sat-text-muted)]";
        label.textContent = current.inactiveLabel;
        listEl.appendChild(label);
      }
      filteredOptions.forEach((option) => {
        listEl.appendChild(renderOptionRow(option));
      });
    }

    const trimmed = query.trim();
    if (current.onCreate && trimmed.length > 0) {
      const exists = [...active, ...current.options].some((item) => item.label.trim().toLowerCase() === normalized);
      if (!exists) {
        const create = mountVanillaButton({
          type: "button",
          className:
            "flex h-7 w-full cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-body text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
          onClick: () => {
            current.onCreate?.(trimmed);
            query = "";
            if (inputControl) inputControl.update({ value: "" });
            renderBody();
            if (current.closeOnSelect ?? true) current.onClose?.();
          },
        });
        create.element.textContent = current.createLabel
          ? current.createLabel(trimmed)
          : `Add "${trimmed}"`;
        rowButtons.push(create);
        listEl.appendChild(create.element);
      }
    }

    if (filteredActive.length === 0 && filteredOptions.length === 0) {
      if (!(current.onCreate && trimmed.length > 0)) {
        const empty = document.createElement("div");
        empty.className = "px-2 py-3 sat-type-compact text-[var(--sat-text-muted)]";
        empty.textContent = current.emptyMessage ?? "No matching items";
        listEl.appendChild(empty);
      }
    }

    for (const action of current.footerActions ?? []) {
      const button = mountVanillaButton({
        type: "button",
        disabled: action.disabled,
        className: cn(
          "flex h-7 w-full cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-compact hover:bg-[var(--sat-surface-3)]",
          action.destructive
            ? "text-[var(--sat-state-danger)]"
            : "text-[var(--sat-text-secondary)]",
        ),
        onClick: () => action.onSelect(),
      });
      if (action.icon) {
        const icon = createIconSvg(action.icon, { size: 12 });
        if (icon) button.element.appendChild(icon);
      }
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = action.label;
      button.element.appendChild(label);
      rowButtons.push(button);
      listEl.appendChild(button.element);
    }
  };
  inputControl = mountVanillaInput({
    ariaLabel:
      current.searchLabel ??
      (current.onCreate ? "Find or create property" : "Search options"),
    value: "",
    className:
      "h-full min-w-0 flex-1 bg-transparent sat-type-compact text-[var(--sat-text-primary)] outline-none focus:outline-none focus-visible:ring-0 border-0 placeholder:text-[var(--sat-text-muted)]",
    attributes: {
      placeholder:
        current.searchPlaceholder ??
        (current.onCreate ? "Find or create…" : "Search…"),
    },
    onValueChange: (next) => {
      query = next;
      inputControl?.update({ value: next });
      renderBody();
    },
  });
  inputEl = inputControl.element as HTMLInputElement;
  bindInputChangeFallback(
    inputEl,
    () => query,
    (next) => {
      query = next;
      inputControl?.update({ value: next });
      renderBody();
    },
    disposables,
  );
  disposables.add(() => inputControl?.destroy());
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      if (query) {
        query = "";
        inputControl?.update({ value: "" });
        renderBody();
      } else {
        current.onEscape?.();
      }
    } else if (
      keyEvent.key === "Enter" &&
      current.onCreate &&
      query.trim()
    ) {
      keyEvent.preventDefault();
      current.onCreate(query.trim());
      query = "";
      inputControl?.update({ value: "" });
      renderBody();
      if (current.closeOnSelect ?? true) current.onClose?.();
    }
  });
  searchWrap.appendChild(inputEl);
  root.append(searchWrap, listEl);
  renderBody();
  if (current.autoFocus) {
    setTimeout(() => {
      if (!disposed) (inputEl ?? listEl).focus();
    }, 0);
  }

  return {
    element: root,
    get inputEl() {
      return inputEl;
    },
    disposables,
    update(next) {
      current = { ...next };
      searchWrap.hidden =
        (current.activeItems?.length ?? 0) + current.options.length === 0 &&
        !current.onCreate;
      inputControl?.update({
        ariaLabel:
          current.searchLabel ??
          (current.onCreate ? "Find or create property" : "Search options"),
      });
      inputControl?.setAttributes({
        placeholder:
          current.searchPlaceholder ??
          (current.onCreate ? "Find or create…" : "Search…"),
      });
      renderBody();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      clearRows();
      disposables.dispose();
      root.remove();
    },
  };
}
