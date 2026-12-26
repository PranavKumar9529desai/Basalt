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
import {
  mountFloatingListbox,
  type FloatingListboxHandle,
} from "./floatingListbox";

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
  let finished = false;
  let query = "";
  let items = [...options.items];
  let vaultTags: string[] = [];
  let vaultTimer: ReturnType<typeof setTimeout> | null = null;
  let vaultSeq = 0;
  let chipButtons: Array<{ destroy(): void }> = [];
  let listbox: FloatingListboxHandle;

  const wrapper = document.createElement("div");
  wrapper.className = "relative min-w-0 flex-1";
  const chips = document.createElement("div");
  chips.className =
    "flex min-w-0 flex-wrap items-center gap-1 rounded-none border-0 bg-transparent px-0 py-0.5";

  const input = mountVanillaInput({
    ariaLabel: options.ariaLabel,
    value: "",
    className: "h-5 min-w-16 flex-1 px-0.5 sat-type-compact",
    attributes: {
      role: "combobox",
      "aria-autocomplete": "list",
      placeholder: options.placeholder ?? "Add tag…",
      autocomplete: "off",
    },
    onValueChange: (next) => {
      query = next;
      input.update({ value: next });
      listbox.setActiveIndex(-1);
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
      listbox.setActiveIndex(-1);
      scheduleVaultLookup();
      renderOptions();
    },
    disposables,
  );
  disposables.add(() => input.destroy());
  chips.appendChild(inputEl);
  wrapper.appendChild(chips);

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
    if (disposed) return;
    listbox.setOptions(
      filteredOptions().map((option) => ({
        value: option.value,
        label: option.label,
      })),
    );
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
    inputEl.focus();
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

  listbox = mountFloatingListbox({
    anchor: wrapper,
    ariaLabel: `${options.ariaLabel} suggestions`,
    ariaTarget: inputEl,
    onPick: (option) => {
      addTag(option.value);
      query = "";
      input.update({ value: "" });
      listbox.setActiveIndex(-1);
      renderOptions();
    },
  });
  disposables.add(() => listbox.destroy());

  disposables.addEventListener(wrapper, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    const handled = listbox.handleKeyDown(keyEvent, {
      onEnter: (picked) => {
        if (picked) addTag(picked.value);
        else commitQuery();
        query = "";
        input.update({ value: "" });
        listbox.setActiveIndex(-1);
        renderOptions();
      },
      onTab: options.onTabMove
        ? (direction) => {
            commitQuery();
            query = "";
            input.update({ value: "" });
            options.onTabMove?.(direction);
          }
        : undefined,
      onEscape: (wasOpen) => {
        if (wasOpen && listbox.getOptions().length > 0) return;
        if (finished || disposed) return;
        finished = true;
        options.onFinish();
      },
    });
    if (!handled && keyEvent.key === "," && query.trim()) {
      keyEvent.preventDefault();
      commitQuery();
      query = "";
      input.update({ value: "" });
      renderOptions();
    }
  });
  disposables.addEventListener(wrapper, "focusout", (event) => {
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && (wrapper.contains(next) || listbox.contains(next))) {
      return;
    }
    if (finished || disposed) return;
    finished = true;
    commitQuery();
    options.onFinish();
  });
  disposables.addEventListener(wrapper, "click", (event) => {
    event.stopPropagation();
  });
  disposables.addEventListener(inputEl, "focus", () => {
    if (finished || disposed) return;
    listbox.setOpen(true);
    renderOptions();
    listbox.position();
  });

  renderChips();
  listbox.setOpen(true);
  renderOptions();
  scheduleVaultLookup();

  return {
    element: wrapper,
    inputEl,
    focus() {
      inputEl.focus();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      finished = true;
      vaultSeq += 1;
      if (vaultTimer) clearTimeout(vaultTimer);
      vaultTimer = null;
      for (const button of chipButtons) button.destroy();
      chipButtons = [];
      disposables.dispose();
      wrapper.remove();
    },
  };
}
