/**
 * Native suggestion input over `mountVanillaInput` for Bases bulk edits
 * (ADR-0151): listbox options, keyboard navigation, blur/Escape dismissal,
 * and focus-preserving option updates.
 */
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { ValueOption } from "../../lib/valueOptions";
import { bindInputChangeFallback } from "./inputBridge";

export interface NativeSuggestionInputOptions {
  readonly value: string;
  readonly options: readonly ValueOption[];
  readonly ariaLabel: string;
  readonly placeholder?: string;
  readonly className?: string;
  readonly inputClassName?: string;
  readonly onChange: (text: string) => void;
  readonly onEnter?: (text: string) => void;
  readonly onEscape?: () => void;
}

export interface NativeSuggestionInputHandle {
  readonly element: HTMLElement;
  readonly inputEl: HTMLInputElement;
  update(next: {
    value?: string;
    options?: readonly ValueOption[];
    placeholder?: string;
  }): void;
  focus(): void;
  destroy(): void;
}

export function mountSuggestionInput(
  options: NativeSuggestionInputOptions,
): NativeSuggestionInputHandle {
  const disposables = new DisposableStore();
  let current = { ...options };
  let draft = options.value;
  let open = false;
  let activeIndex = -1;
  let disposed = false;
  const optionButtons: Array<{ destroy(): void }> = [];

  const wrapper = document.createElement("div");
  wrapper.className = "relative min-w-0 flex-1";
  const input = mountVanillaInput({
    ariaLabel: options.ariaLabel,
    value: options.value,
    className:
      options.inputClassName ??
      "h-7 w-44 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-none",
    attributes: {
      placeholder: options.placeholder ?? "",
      autocomplete: "off",
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": false,
    },
    onValueChange: (next) => {
      draft = next;
      input.update({ value: next });
      current.onChange(next);
      showList();
    },
  });
  const inputEl = input.element as HTMLInputElement;
  bindInputChangeFallback(
    inputEl,
    () => draft,
    (next) => {
      draft = next;
      input.update({ value: next });
      current.onChange(next);
      showList();
    },
    disposables,
  );

  const dropdown = document.createElement("div");
  dropdown.setAttribute("role", "listbox");
  dropdown.setAttribute("aria-label", `${options.ariaLabel} suggestions`);
  dropdown.className =
    "absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-auto rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";
  dropdown.hidden = true;

  const filtered = (): readonly ValueOption[] => {
    const query = draft.trim().toLowerCase();
    const all = current.options;
    if (!query) return all;
    return all.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        option.value.toLowerCase().includes(query),
    );
  };

  const renderOptions = () => {
    for (const btn of optionButtons) btn.destroy();
    optionButtons.length = 0;
    dropdown.replaceChildren();
    const items = filtered();
    items.forEach((option, index) => {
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
        onClick: () => pick(option),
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
    const visible = open && items.length > 0;
    dropdown.hidden = !visible;
    inputEl.setAttribute("aria-expanded", String(visible));
  };

  const showList = () => {
    open = true;
    activeIndex = -1;
    renderOptions();
  };

  const closeList = () => {
    open = false;
    activeIndex = -1;
    renderOptions();
  };

  const pick = (option: ValueOption) => {
    draft = option.value;
    input.update({ value: option.value });
    current.onChange(option.value);
    closeList();
  };

  disposables.addEventListener(inputEl, "focus", showList);
  disposables.addEventListener(inputEl, "click", showList);
  disposables.addEventListener(inputEl, "blur", () => {
    if (disposed) return;
    closeList();
  });
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    const items = filtered();
    if (keyEvent.key === "ArrowDown" && items.length > 0) {
      keyEvent.preventDefault();
      open = true;
      activeIndex = (activeIndex + 1) % items.length;
      renderOptions();
    } else if (keyEvent.key === "ArrowUp" && items.length > 0) {
      keyEvent.preventDefault();
      open = true;
      activeIndex = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
      renderOptions();
    } else if (keyEvent.key === "Enter") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      const picked = activeIndex >= 0 ? items[activeIndex] : undefined;
      if (picked) pick(picked);
      else {
        closeList();
        current.onEnter?.(draft);
      }
    } else if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      if (open) closeList();
      else current.onEscape?.();
    }
  });

  wrapper.append(inputEl, dropdown);

  return {
    element: wrapper,
    inputEl,
    update(next) {
      if (next.options) {
        current = { ...current, options: next.options };
        if (open) renderOptions();
      }
      if (next.placeholder !== undefined) {
        current = { ...current, placeholder: next.placeholder };
        inputEl.setAttribute("placeholder", next.placeholder);
      }
      if (next.value !== undefined && next.value !== draft) {
        draft = next.value;
        input.update({ value: next.value });
      } else if (next.value !== undefined) {
        draft = next.value;
      }
    },
    focus() {
      inputEl.focus();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      for (const btn of optionButtons) btn.destroy();
      optionButtons.length = 0;
      input.destroy();
      disposables.dispose();
      wrapper.remove();
    },
  };
}
