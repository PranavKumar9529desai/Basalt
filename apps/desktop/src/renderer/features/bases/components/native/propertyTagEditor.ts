/**
 * Native Bases multi-value tag editor (ADR-0151): chips with remove buttons,
 * combobox input, merged vault/visible-row suggestions excluding present
 * items, keyboard add/navigation/Tab/Escape, and blur commit.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import { mergeTagOptions, fetchVaultTagValues } from "../../lib/valueOptions";
import type { ValueOptions } from "../../lib/valueOptions";
import { bindInputChangeFallback } from "./inputBridge";

export interface NativePropertyTagEditorOptions {
  readonly ariaLabel: string;
  readonly items: readonly string[];
  readonly valueOptions?: ValueOptions;
  readonly isTagColumn: boolean;
  readonly placeholder?: string;
  readonly onAdd: (tag: string) => void;
  readonly onRemove: (tag: string) => void;
  readonly onFinish: () => void;
  readonly onTabMove?: (direction: 1 | -1) => void;
}

export interface NativePropertyTagEditorHandle {
  readonly element: HTMLElement;
  readonly inputEl: HTMLInputElement;
  focus(): void;
  destroy(): void;
}

function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#/, "").replace(/,$/, "").trim();
}

export function mountPropertyTagEditor(
  options: NativePropertyTagEditorOptions,
): NativePropertyTagEditorHandle {
  const disposables = new DisposableStore();
  let disposed = false;
  let query = "";
  let items = [...options.items];
  let vaultTags: string[] = [];
  let activeIndex = -1;
  let vaultTimer: ReturnType<typeof setTimeout> | null = null;
  let vaultSeq = 0;
  let open = true;
  const optionButtons: Array<{ destroy(): void }> = [];
  let chipButtons: Array<{ destroy(): void }> = [];

  const wrapper = document.createElement("div");
  wrapper.className = "relative min-w-0 flex-1";
  const chips = document.createElement("div");
  chips.className =
    "flex min-w-0 flex-wrap items-center gap-1 rounded-none border-0 bg-transparent px-0 py-0.5";
  const dropdown = document.createElement("div");
  const listId = `bases-tag-list-${Math.random().toString(36).slice(2)}`;
  dropdown.id = listId;
  dropdown.setAttribute("role", "listbox");
  dropdown.setAttribute("aria-label", `${options.ariaLabel} suggestions`);
  dropdown.className =
    "absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-auto rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";

  const input = mountVanillaInput({
    ariaLabel: options.ariaLabel,
    value: "",
    className: "h-5 min-w-16 flex-1 px-0.5 sat-type-compact",
    attributes: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": "true",
      "aria-controls": listId,
      placeholder: options.placeholder ?? "Add tag…",
      autocomplete: "off",
    },
    onValueChange: (next) => {
      query = next;
      input.update({ value: next });
      activeIndex = -1;
      scheduleVaultLookup();
      renderOptions();
    },
  });
  const inputEl = input.element as HTMLInputElement;
  bindInputChangeFallback(
    inputEl,
    () => query,
    (next) => {
      query = next;
      input.update({ value: next });
      activeIndex = -1;
      scheduleVaultLookup();
      renderOptions();
    },
    disposables,
  );
  disposables.add(() => input.destroy());
  chips.appendChild(inputEl);
  wrapper.append(chips, dropdown);

  const filteredOptions = () => {
    const merged = mergeTagOptions(
      vaultTags,
      options.valueOptions?.values ?? [],
      items,
    );
    const needle = query.trim().toLowerCase();
    if (!needle) return merged;
    return merged.filter(
      (item) =>
        item.label.toLowerCase().includes(needle) ||
        item.value.toLowerCase().includes(needle),
    );
  };

  const renderChips = () => {
    for (const button of chipButtons) button.destroy();
    chipButtons = [];
    for (const child of Array.from(chips.children)) {
      if (child !== inputEl) child.remove();
    }
    for (const item of items) {
      const chip = document.createElement("span");
      chip.className =
        "inline-flex items-center gap-1 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-1.5 py-0 sat-type-micro font-normal text-[var(--sat-text-primary)]";
      const text = document.createElement("span");
      text.className = "max-w-32 truncate";
      text.textContent = item;
      chip.appendChild(text);
      const remove = mountVanillaButton({
        type: "button",
        ariaLabel: `Remove ${item}`,
        className:
          "inline-flex cursor-pointer items-center text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        onClick: (event) => {
          event?.stopPropagation();
          removeItem(item);
        },
      });
      const icon = createIconSvg("x", { size: 10 });
      if (icon) remove.element.appendChild(icon);
      chipButtons.push(remove);
      chip.appendChild(remove.element);
      chips.insertBefore(chip, inputEl);
    }
  };

  const renderOptions = () => {
    for (const button of optionButtons) button.destroy();
    optionButtons.length = 0;
    dropdown.replaceChildren();
    const optionsList = open ? filteredOptions() : [];
    dropdown.hidden = optionsList.length === 0;
    inputEl.setAttribute("aria-expanded", String(!dropdown.hidden));
    optionsList.forEach((option, index) => {
      const button = mountVanillaButton({
        type: "button",
        className:
          index === activeIndex
            ? "flex w-full cursor-pointer items-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-primary)]"
            : "flex w-full cursor-pointer items-center rounded-[var(--sat-radius-sm)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)]",
        attributes: {
          role: "option",
          "aria-selected": index === activeIndex,
        },
        onClick: () => {
          addTag(option.value);
          query = "";
          input.update({ value: "" });
          renderOptions();
        },
      });
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = option.label;
      button.element.appendChild(label);
      disposables.addEventListener(button.element, "pointerdown", (event) =>
        event.preventDefault(),
      );
      optionButtons.push(button);
      dropdown.appendChild(button.element);
    });
  };

  const addTag = (raw: string): void => {
    const tag = normalizeTag(raw);
    if (!tag || items.includes(tag)) return;
    items = [...items, tag];
    options.onAdd(tag);
    renderChips();
  };

  const removeItem = (item: string): void => {
    if (!items.includes(item)) return;
    items = items.filter((entry) => entry !== item);
    options.onRemove(item);
    renderChips();
    renderOptions();
  };

  const commitQuery = () => {
    const tag = normalizeTag(query);
    if (!tag) return;
    addTag(tag);
  };

  const scheduleVaultLookup = () => {
    if (!options.isTagColumn) return;
    if (vaultTimer) clearTimeout(vaultTimer);
    const seq = ++vaultSeq;
    vaultTimer = setTimeout(() => {
      vaultTimer = null;
      void fetchVaultTagValues(query).then((tags) => {
        if (disposed || seq !== vaultSeq) return;
        vaultTags = tags;
        renderOptions();
      });
    }, 200);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const list = filteredOptions();
    if (event.key === "ArrowDown" && list.length > 0) {
      event.preventDefault();
      open = true;
      activeIndex = (activeIndex + 1) % list.length;
      renderOptions();
    } else if (event.key === "ArrowUp" && list.length > 0) {
      event.preventDefault();
      open = true;
      activeIndex = activeIndex <= 0 ? list.length - 1 : activeIndex - 1;
      renderOptions();
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const picked = activeIndex >= 0 ? list[activeIndex] : undefined;
      if (picked) {
        addTag(picked.value);
        query = "";
        input.update({ value: "" });
        renderOptions();
      } else {
        commitQuery();
        query = "";
        input.update({ value: "" });
        renderOptions();
      }
    } else if (event.key === "Tab" && options.onTabMove) {
      event.preventDefault();
      event.stopPropagation();
      commitQuery();
      options.onTabMove(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (open && list.length > 0) {
        open = false;
        renderOptions();
      } else {
        options.onFinish();
      }
    } else if (event.key === "," && query.trim()) {
      event.preventDefault();
      commitQuery();
      query = "";
      input.update({ value: "" });
      renderOptions();
    }
  };

  disposables.addEventListener(wrapper, "keydown", (event) =>
    handleKeyDown(event as KeyboardEvent),
  );
  disposables.addEventListener(wrapper, "focusout", (event) => {
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && wrapper.contains(next)) return;
    commitQuery();
    options.onFinish();
  });
  disposables.addEventListener(wrapper, "click", (event) => {
    event.stopPropagation();
  });

  renderChips();
  scheduleVaultLookup();
  renderOptions();

  return {
    element: wrapper,
    inputEl,
    focus() {
      inputEl.focus();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      vaultSeq += 1;
      if (vaultTimer) clearTimeout(vaultTimer);
      vaultTimer = null;
      for (const button of optionButtons) button.destroy();
      optionButtons.length = 0;
      for (const button of chipButtons) button.destroy();
      chipButtons = [];
      disposables.dispose();
      wrapper.remove();
    },
  };
}
