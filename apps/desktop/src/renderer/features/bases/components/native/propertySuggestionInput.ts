/**
 * Free-text inline cell editor with suggestion options for the native Bases
 * table grid (T38 / #637 proof slice, ADR-0151). Matches the legacy
 * `SuggestionInput` keyboard contract: listbox options, Arrow navigation,
 * Enter commit, Tab commit-and-move, Escape cancel, and blur commit.
 */
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore, signal } from "@workspace/utils/pure";
import type { ValueOption } from "../../lib/valueOptions";
import { bindInputChangeFallback } from "./inputBridge";

export interface PropertySuggestionInputOptions {
  readonly value: string;
  readonly options: readonly ValueOption[];
  readonly ariaLabel: string;
  readonly className?: string;
  readonly onChange: (text: string) => void;
  readonly onCommit: (text: string) => void;
  readonly onTabMove?: (direction: 1 | -1, text: string) => void;
  readonly onEscape?: () => void;
}

export interface PropertySuggestionInputHandle {
  readonly element: HTMLElement;
  readonly inputEl: HTMLInputElement;
  focus(): void;
  destroy(): void;
}

export function mountPropertySuggestionInput(
  options: PropertySuggestionInputOptions,
): PropertySuggestionInputHandle {
  const disposables = new DisposableStore();
  let draft = options.value;
  let open = false;
  let activeIndex = -1;
  let disposed = false;
  const optionsSig = signal<readonly ValueOption[]>(options.options);
  const activeSig = signal(-1);
  const optionButtons: Array<{ destroy(): void }> = [];

  const input = mountVanillaInput({
    ariaLabel: options.ariaLabel,
    value: options.value,
    className: options.className,
    attributes: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": false,
    },
    onValueChange: (next) => {
      draft = next;
      input.update({ value: next });
      options.onChange(next);
      open = true;
      activeIndex = -1;
      activeSig.set(-1);
      syncOptions();
      dropdown.hidden = filtered().length === 0;
      inputEl.setAttribute(
        "aria-expanded",
        String(open && filtered().length > 0),
      );
    },
  });
  disposables.add(() => input.destroy());
  const inputEl = input.element as HTMLInputElement;
  bindInputChangeFallback(
    inputEl,
    () => draft,
    (next) => {
      draft = next;
      input.update({ value: next });
      options.onChange(next);
      open = true;
      activeIndex = -1;
      activeSig.set(-1);
      syncOptions();
      dropdown.hidden = filtered().length === 0;
      inputEl.setAttribute(
        "aria-expanded",
        String(open && filtered().length > 0),
      );
    },
    disposables,
  );

  const filtered = () => {
    const query = draft.trim().toLowerCase();
    const all = optionsSig.get();
    if (!query) return all;
    return all.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        option.value.toLowerCase().includes(query),
    );
  };

  const dropdown = document.createElement("div");
  dropdown.setAttribute("role", "listbox");
  dropdown.setAttribute("aria-label", `${options.ariaLabel} suggestions`);
  dropdown.className =
    "absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-auto rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)]";
  dropdown.hidden = true;

  const pick = (option: ValueOption) => {
    draft = option.value;
    input.update({ value: option.value });
    options.onChange(option.value);
    open = false;
    inputEl.setAttribute("aria-expanded", "false");
    dropdown.hidden = true;
    options.onCommit(option.value);
  };

  const syncOptions = () => {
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
      disposables.addEventListener(button.element, "pointerdown", (event) => {
        event.preventDefault();
      });
      optionButtons.push(button);
      dropdown.appendChild(button.element);
    });
  };

  const closeList = () => {
    open = false;
    activeIndex = -1;
    activeSig.set(-1);
    dropdown.hidden = true;
    inputEl.setAttribute("aria-expanded", "false");
  };

  const showList = () => {
    open = true;
    activeIndex = -1;
    activeSig.set(-1);
    syncOptions();
    dropdown.hidden = filtered().length === 0;
    inputEl.setAttribute("aria-expanded", String(!dropdown.hidden));
  };

  disposables.addEventListener(inputEl, "focus", showList);
  disposables.addEventListener(inputEl, "click", showList);
  disposables.addEventListener(inputEl, "blur", () => {
    if (disposed) return;
    closeList();
    options.onCommit(draft);
  });
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    const items = filtered();
    if (keyEvent.key === "ArrowDown" && items.length > 0) {
      keyEvent.preventDefault();
      open = true;
      activeIndex = (activeIndex + 1) % items.length;
      activeSig.set(activeIndex);
      syncOptions();
      dropdown.hidden = false;
      inputEl.setAttribute("aria-expanded", "true");
    } else if (keyEvent.key === "ArrowUp" && items.length > 0) {
      keyEvent.preventDefault();
      open = true;
      activeIndex = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
      activeSig.set(activeIndex);
      syncOptions();
      dropdown.hidden = false;
      inputEl.setAttribute("aria-expanded", "true");
    } else if (keyEvent.key === "Enter") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      const picked = activeIndex >= 0 ? items[activeIndex] : undefined;
      if (picked) {
        pick(picked);
      } else {
        closeList();
        options.onCommit(draft);
      }
    } else if (keyEvent.key === "Tab" && options.onTabMove) {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      closeList();
      options.onTabMove(keyEvent.shiftKey ? -1 : 1, draft);
    } else if (keyEvent.key === "Escape") {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      if (open) {
        closeList();
      } else {
        options.onEscape?.();
      }
    }
  });

  const wrapper = document.createElement("div");
  wrapper.className = "relative min-w-0 flex-1";
  wrapper.append(inputEl, dropdown);

  return {
    element: wrapper,
    inputEl,
    focus() {
      inputEl.focus();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      for (const btn of optionButtons) btn.destroy();
      optionButtons.length = 0;
      disposables.dispose();
      wrapper.remove();
    },
  };
}
