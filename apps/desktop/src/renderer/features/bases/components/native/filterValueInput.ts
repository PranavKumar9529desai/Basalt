/**
 * Native filter value suggestion input with keyboard navigation and focus
 * preservation over `mountVanillaInput` (T38 / #637 proof slice, ADR-0151).
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow } from "@workspace/ui/lib/dom-signals";
import { DisposableStore, signal } from "@workspace/utils/pure";
import {
  getFilterValueSuggestions,
  type FilterValueSuggestion,
} from "../../lib/filterSuggestions";
import type { BaseResult } from "../../types";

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

  const suggestionsSig = signal<readonly FilterValueSuggestion[]>([]);
  const listOpenSig = signal(false);
  const activeIdxSig = signal(-1);
  let draft = options.value;
  let reqSeq = 0;
  let disposed = false;
  let suggestionButtons: Array<{ destroy(): void }> = [];

  const input = mountVanillaInput({
    ariaLabel: "Filter value",
    value: options.value,
    className:
      "h-7 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)]",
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

  const dropdown = document.createElement("div");
  dropdown.setAttribute("role", "listbox");
  dropdown.setAttribute("aria-label", "Filter value suggestions");
  dropdown.className =
    "absolute left-0 right-0 top-full z-50 mt-1 max-h-48 overflow-auto rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";
  bindShow(
    dropdown,
    () => listOpenSig.get() && suggestionsSig.get().length > 0,
    disposables,
  );

  const loadSuggestions = async (query: string) => {
    const seq = ++reqSeq;
    const items = await getFilterValueSuggestions({
      property: options.property,
      operator: options.operator,
      query,
      result: options.result,
      vaultFolders: options.listFolders?.(),
    });
    if (seq !== reqSeq || disposed) return;
    suggestionsSig.set(items);
    activeIdxSig.set(-1);
    renderSuggestions();
  };

  const renderSuggestions = () => {
    for (const btn of suggestionButtons) btn.destroy();
    suggestionButtons = [];
    dropdown.replaceChildren();
    const items = suggestionsSig.get();
    const active = activeIdxSig.get();
    inputEl.setAttribute(
      "aria-expanded",
      String(listOpenSig.get() && items.length > 0),
    );
    items.forEach((item, index) => {
      const button = mountVanillaButton({
        type: "button",
        className:
          index === active
            ? "flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-primary)]"
            : "flex w-full cursor-pointer items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 py-1 text-left sat-type-compact text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-3)]",
        attributes: {
          role: "option",
          "aria-selected": index === active,
        },
        onClick: () => {
          draft = item.value;
          input.update({ value: item.value });
          listOpenSig.set(false);
          options.onCommit(item.value);
        },
      });
      const btn = button.element;
      if (item.icon) {
        const icon = createIconSvg(item.icon, {
          size: 12,
          className: "shrink-0 text-[var(--sat-text-muted)]",
        });
        if (icon) btn.appendChild(icon);
      }
      const label = document.createElement("span");
      label.className = "truncate";
      label.textContent = item.label;
      btn.appendChild(label);
      disposables.addEventListener(btn, "pointerdown", (event) => {
        event.preventDefault();
      });
      suggestionButtons.push(button);
      dropdown.appendChild(btn);
    });
  };

  disposables.addEventListener(inputEl, "focus", () => {
    listOpenSig.set(true);
    void loadSuggestions(draft);
  });
  disposables.addEventListener(inputEl, "click", () => {
    listOpenSig.set(true);
    void loadSuggestions(draft);
  });
  disposables.addEventListener(inputEl, "blur", () => {
    listOpenSig.set(false);
    inputEl.setAttribute("aria-expanded", "false");
  });
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    const items = suggestionsSig.get();
    if (keyEvent.key === "ArrowDown" && items.length > 0) {
      keyEvent.preventDefault();
      listOpenSig.set(true);
      activeIdxSig.set((activeIdxSig.get() + 1) % items.length);
      renderSuggestions();
    } else if (keyEvent.key === "ArrowUp" && items.length > 0) {
      keyEvent.preventDefault();
      listOpenSig.set(true);
      activeIdxSig.set(
        activeIdxSig.get() <= 0 ? items.length - 1 : activeIdxSig.get() - 1,
      );
      renderSuggestions();
    } else if (keyEvent.key === "Enter") {
      keyEvent.preventDefault();
      const active = activeIdxSig.get();
      const picked = active >= 0 ? items[active]?.value : undefined;
      const next = picked ?? draft;
      draft = next;
      input.update({ value: next });
      listOpenSig.set(false);
      options.onCommit(next);
    } else if (keyEvent.key === "Escape" && listOpenSig.get()) {
      keyEvent.stopPropagation();
      listOpenSig.set(false);
      inputEl.setAttribute("aria-expanded", "false");
    }
  });

  wrapper.append(inputEl, dropdown);
  return {
    element: wrapper,
    destroy() {
      disposed = true;
      reqSeq += 1;
      for (const btn of suggestionButtons) btn.destroy();
      suggestionButtons = [];
      disposables.dispose();
      wrapper.remove();
    },
  };
}
