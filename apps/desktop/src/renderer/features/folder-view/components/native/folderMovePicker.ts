import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaInputOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { deriveSearchLabel } from "@workspace/ui/lib/search-label";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore } from "@workspace/utils/pure";
import { folderMoveOptions } from "../../lib/folderMove";
import type { FolderPathRow } from "../../types";

export interface FolderMovePickerOptions {
  readonly folders: readonly FolderPathRow[];
  readonly searchPlaceholder?: string;
  readonly listLabel?: string;
  readonly emptyMessage?: string;
  readonly filterThreshold?: number;
  readonly maxHeightClassName?: string;
  readonly autoFocus?: boolean;
  readonly onEscape?: () => void;
  readonly onArrowLeft?: () => void;
  readonly onSelect: (folderPath: string) => void;
}

export interface FolderMovePickerHandle {
  readonly element: HTMLDivElement;
  destroy(): void;
}

interface PickerOption {
  readonly id: string;
  readonly label: string;
  readonly keywords?: string;
}

function matchesQuery(option: PickerOption, normalized: string): boolean {
  if (!normalized) return true;
  const haystack = option.keywords
    ? `${option.label} ${option.keywords}`.toLowerCase()
    : option.label.toLowerCase();
  return haystack.includes(normalized);
}

/**
 * Native folder move target picker: filter input + keyboard-navigable listbox
 * mirroring the searchable picker used by folder selection and entry menus.
 */
export function mountFolderMovePicker(
  options: FolderMovePickerOptions,
): FolderMovePickerHandle {
  const disposables = new DisposableStore();
  const allOptions: readonly PickerOption[] = folderMoveOptions(options.folders);
  const searchPlaceholder = options.searchPlaceholder ?? "Filter folders…";
  const filterThreshold = options.filterThreshold ?? 0;
  const showSearch = allOptions.length > filterThreshold;
  const listLabel = options.listLabel ?? "Options";
  const emptyMessage = options.emptyMessage ?? "No matching items";
  const maxHeightClassName = options.maxHeightClassName ?? "max-h-96";

  let query = "";
  let activeIndex = 0;
  let destroyed = false;
  let listEl!: HTMLDivElement;
  let inputControl: VanillaControl<VanillaInputOptions> | null = null;

  const root = document.createElement("div");
  root.dataset.searchablePicker = "true";
  root.className = "flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-1";
  root.setAttribute("data-folder-move-picker", "true");

  const filtered = (): PickerOption[] => {
    const normalized = query.trim().toLowerCase();
    return allOptions.filter((option) => matchesQuery(option, normalized));
  };

  const activate = (option: PickerOption | undefined) => {
    if (!option || destroyed) return;
    options.onSelect(option.id);
  };

  const optionControls = new Map<
    HTMLButtonElement,
    { control: VanillaControl<VanillaButtonOptions>; option: PickerOption }
  >();

  const clearList = () => {
    for (const record of optionControls.values()) {
      record.control.destroy();
    }
    optionControls.clear();
    listEl.replaceChildren();
  };

  const renderList = () => {
    clearList();
    const matches = filtered();
    if (matches.length === 0) {
      const empty = document.createElement("div");
      empty.className =
        "px-2 py-3 text-center sat-type-compact text-[var(--sat-text-muted)]";
      empty.textContent = emptyMessage;
      listEl.appendChild(empty);
      return;
    }
    if (activeIndex >= matches.length) activeIndex = matches.length - 1;
    if (activeIndex < 0) activeIndex = 0;
    matches.forEach((option, index) => {
      const control = mountVanillaButton({
        type: "button",
        className: cn(
          "relative flex h-7 w-full cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-body text-[var(--sat-text-primary)] outline-hidden hover:bg-[var(--sat-surface-3)] focus-visible:bg-[var(--sat-surface-3)]",
          index === activeIndex && "bg-[var(--sat-surface-3)]",
        ),
        attributes: {
          role: "option",
          "aria-selected": index === activeIndex ? "true" : "false",
          "data-picker-index": String(index),
        },
        onClick: () => activate(option),
      });
      const icon = createIconSvg("folder", {
        size: 14,
        className: "shrink-0 text-[var(--sat-text-muted)]",
      });
      if (icon) control.element.appendChild(icon);
      const label = document.createElement("span");
      label.className = "min-w-0 flex-1 truncate";
      label.textContent = option.label;
      control.element.appendChild(label);
      disposables.addEventListener(control.element, "mousemove", () => {
        if (activeIndex === index) return;
        activeIndex = index;
        updateHighlight();
      });
      optionControls.set(control.element as HTMLButtonElement, { control, option });
      listEl.appendChild(control.element);
    });
    updateHighlight();
  };

  const updateHighlight = () => {
    const records = [...optionControls.values()];
    records.forEach((record, index) => {
      const highlighted = index === activeIndex;
      record.control.update({
        className: cn(
          "relative flex h-7 w-full cursor-pointer items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 text-left sat-type-body text-[var(--sat-text-primary)] outline-hidden hover:bg-[var(--sat-surface-3)] focus-visible:bg-[var(--sat-surface-3)]",
          highlighted && "bg-[var(--sat-surface-3)]",
        ),
      });
      record.control.setAttributes({
        role: "option",
        "aria-selected": highlighted ? "true" : "false",
        "data-picker-index": String(index),
      });
      if (highlighted) {
        record.control.element.scrollIntoView?.({ block: "nearest" });
      }
    });
  };

  if (showSearch) {
    const searchWrap = document.createElement("div");
    searchWrap.className =
      "w-full border-b border-[var(--sat-layout-border)] pb-1";
    inputControl = mountVanillaInput({
      type: "search",
      value: "",
      ariaLabel: deriveSearchLabel(searchPlaceholder),
      className:
        "h-7 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      attributes: { placeholder: searchPlaceholder },
      onValueChange: (value) => {
        if (query === value) return;
        query = value;
        activeIndex = 0;
        renderList();
      },
    });
    disposables.add(() => inputControl?.destroy());
    const inputEl = inputControl.element as HTMLInputElement;
    inputEl.setAttribute("placeholder", searchPlaceholder);
    const read = () => {
      if (query === inputEl.value) return;
      query = inputEl.value;
      activeIndex = 0;
      renderList();
    };
    disposables.addEventListener(inputEl, "input", read);
    disposables.addEventListener(inputEl, "change", read);
    searchWrap.appendChild(inputEl);
    root.appendChild(searchWrap);
  }

  listEl = document.createElement("div");
  listEl.setAttribute("role", "listbox");
  listEl.setAttribute("aria-label", listLabel);
  listEl.dataset.searchablePickerList = "true";
  listEl.tabIndex = showSearch ? -1 : 0;
  listEl.className = cn(
    "flex flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain outline-hidden",
    maxHeightClassName,
  );

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const count = filtered().length;
      if (count > 0) {
        activeIndex = (Math.min(activeIndex, count - 1) + 1) % count;
        updateHighlight();
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const count = filtered().length;
      if (count > 0) {
        activeIndex = (Math.min(activeIndex, count - 1) - 1 + count) % count;
        updateHighlight();
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      const count = filtered().length;
      if (count > 0) {
        activeIndex = event.key === "Home" ? 0 : count - 1;
        updateHighlight();
      }
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      activate(filtered()[activeIndex]);
      return;
    }
    if (event.key === "Escape") {
      if (query) {
        event.preventDefault();
        event.stopPropagation();
        query = "";
        activeIndex = 0;
        if (inputControl) {
          inputControl.update({ value: "" });
          (inputControl.element as HTMLInputElement).value = "";
        }
        renderList();
      } else if (options.onEscape) {
        event.preventDefault();
        event.stopPropagation();
        options.onEscape();
      }
      return;
    }
    if (event.key === "ArrowLeft" && options.onArrowLeft) {
      event.preventDefault();
      event.stopPropagation();
      options.onArrowLeft();
    }
  };

  disposables.addEventListener(root, "keydown", handleKeyDown);
  root.appendChild(listEl);
  renderList();

  if (options.autoFocus !== false) {
    disposables.setTimeout(() => {
      if (destroyed) return;
      if (showSearch && inputControl) {
        (inputControl.element as HTMLInputElement).focus();
      } else {
        listEl.focus();
      }
    }, 0);
  }

  return {
    element: root,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearList();
      disposables.dispose();
      root.remove();
    },
  };
}
