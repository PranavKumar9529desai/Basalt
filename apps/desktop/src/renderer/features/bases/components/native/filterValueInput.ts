/**
 * Native filter value suggestion input with keyboard navigation, empty state
 * and focus preservation over `mountVanillaInput` (ADR-0151).
 */
import { mountVanillaInput } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import {
  getFilterValueSuggestions,
  type FilterValueSuggestion,
} from "../../lib/filterSuggestions";
import type { BaseResult } from "../../types";
import {
  mountFloatingListbox,
  type FloatingListboxHandle,
} from "./floatingListbox";

export interface NativeFilterValueInputOptions {
  readonly property: string;
  readonly operator: string;
  readonly value: string;
  readonly result: BaseResult | null;
  readonly listFolders?: () => string[];
  readonly onChange: (value: string) => void;
  readonly onCommit: (value: string) => void;
}

export function mountFilterValueInput(
  options: NativeFilterValueInputOptions,
): { element: HTMLElement; destroy(): void } {
  const disposables = new DisposableStore();
  const wrapper = document.createElement("div");
  wrapper.className = "relative min-w-20 flex-1";
  let draft = options.value;
  let reqSeq = 0;
  let disposed = false;
  let loaded = false;
  let suggestions: readonly FilterValueSuggestion[] = [];
  let listbox: FloatingListboxHandle;

  const syncList = () => {
    const items = suggestions.map((item) => ({
      value: item.value,
      label: item.label,
      ...(item.icon ? { icon: item.icon } : {}),
    }));
    listbox.setOptions(
      items,
      loaded && items.length === 0 ? "No matching values" : undefined,
    );
  };

  const loadSuggestions = async (query: string) => {
    const seq = ++reqSeq;
    loaded = false;
    const items = await getFilterValueSuggestions({
      property: options.property,
      operator: options.operator,
      query,
      result: options.result,
      vaultFolders: options.listFolders?.(),
    });
    if (seq !== reqSeq || disposed) return;
    suggestions = items;
    loaded = true;
    listbox.setActiveIndex(-1);
    syncList();
  };

  const input = mountVanillaInput({
    ariaLabel: "Filter value",
    value: options.value,
    className:
      "h-7 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none focus:outline-none focus-visible:ring-0 placeholder:text-[var(--sat-text-muted)]",
    attributes: {
      placeholder: "Value…",
      autocomplete: "off",
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": false,
    },
    onValueChange: (next) => {
      draft = next;
      input.update({ value: next });
      options.onChange(next);
      void loadSuggestions(next);
    },
  });
  disposables.add(() => input.destroy());
  const inputEl = input.element as HTMLInputElement;

  listbox = mountFloatingListbox({
    anchor: wrapper,
    ariaLabel: "Filter value suggestions",
    ariaTarget: inputEl,
    onPick: (option) => {
      draft = option.value;
      input.update({ value: option.value });
      listbox.setOpen(false);
      options.onCommit(option.value);
    },
  });
  disposables.add(() => listbox.destroy());

  const openSuggestions = () => {
    if (disposed) return;
    listbox.setOpen(true);
    syncList();
    void loadSuggestions(draft);
  };

  disposables.addEventListener(inputEl, "focus", openSuggestions);
  disposables.addEventListener(inputEl, "click", openSuggestions);
  disposables.addEventListener(inputEl, "blur", () => {
    listbox.setOpen(false);
    if (draft !== options.value) options.onCommit(draft);
  });
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key === "Escape" && !listbox.isOpen()) return;
    listbox.handleKeyDown(keyEvent, {
      onEnter: (option) => {
        const next = option?.value ?? draft;
        draft = next;
        input.update({ value: next });
        listbox.setOpen(false);
        options.onCommit(next);
      },
    });
  });

  wrapper.appendChild(inputEl);

  return {
    element: wrapper,
    destroy() {
      if (disposed) return;
      disposed = true;
      reqSeq += 1;
      disposables.dispose();
      wrapper.remove();
    },
  };
}
