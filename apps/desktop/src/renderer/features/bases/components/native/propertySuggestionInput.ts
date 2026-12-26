/**
 * Free-text inline cell editor with suggestion options for the native Bases
 * table grid (T38 / #637 proof slice, ADR-0151). Matches the legacy
 * `SuggestionInput` keyboard contract: portaled listbox options, Arrow
 * navigation, Enter commit, Tab commit-and-move, Escape cancel, and blur commit.
 */
import { mountVanillaInput } from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";
import type { ValueOption } from "../../lib/valueOptions";
import { bindInputChangeFallback } from "./inputBridge";
import {
  mountFloatingListbox,
  type FloatingListboxHandle,
  type FloatingListboxOption,
} from "./floatingListbox";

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
  const wrapper = document.createElement("div");
  wrapper.className = "relative min-w-0 flex-1";
  let draft = options.value;
  let finished = false;
  let disposed = false;
  let listbox: FloatingListboxHandle;

  const filtered = (): readonly ValueOption[] => {
    const query = draft.trim().toLowerCase();
    const all = options.options;
    if (!query) return all;
    return all.filter(
      (option) =>
        option.label.toLowerCase().includes(query) ||
        option.value.toLowerCase().includes(query),
    );
  };

  const syncList = (openList: boolean) => {
    listbox.setOptions(
      filtered().map((option) => ({
        value: option.value,
        label: option.label,
      })),
    );
    if (openList) listbox.setOpen(true);
  };

  const pick = (option: FloatingListboxOption) => {
    if (finished || disposed) return;
    finished = true;
    draft = option.value;
    input.update({ value: option.value });
    options.onChange(option.value);
    listbox.setOpen(false);
    options.onCommit(option.value);
  };

  const input = mountVanillaInput({
    ariaLabel: options.ariaLabel,
    value: options.value,
    className: options.className,
    attributes: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": false,
      autocomplete: "off",
    },
    onValueChange: (next) => {
      draft = next;
      input.update({ value: next });
      options.onChange(next);
      listbox.setActiveIndex(-1);
      syncList(true);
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
      listbox.setActiveIndex(-1);
      syncList(true);
    },
    disposables,
  );

  listbox = mountFloatingListbox({
    anchor: wrapper,
    ariaLabel: `${options.ariaLabel} suggestions`,
    ariaTarget: inputEl,
    onPick: (option) => pick(option),
  });
  disposables.add(() => listbox.destroy());

  const closeList = () => {
    listbox.setActiveIndex(-1);
    listbox.setOpen(false);
  };

  const showList = () => {
    if (finished || disposed) return;
    listbox.setActiveIndex(-1);
    syncList(true);
  };

  disposables.addEventListener(inputEl, "focus", showList);
  disposables.addEventListener(inputEl, "click", showList);
  disposables.addEventListener(inputEl, "blur", () => {
    if (disposed || finished) return;
    finished = true;
    closeList();
    options.onCommit(draft);
  });
  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    listbox.handleKeyDown(keyEvent, {
      onEnter: (picked) => {
        if (picked) {
          pick(picked);
          return;
        }
        if (finished || disposed) return;
        finished = true;
        closeList();
        options.onCommit(draft);
      },
      onTab: options.onTabMove
        ? (direction) => {
            if (finished || disposed) return;
            finished = true;
            closeList();
            options.onTabMove?.(direction, draft);
          }
        : undefined,
      onEscape: () => {
        if (finished || disposed) return;
        finished = true;
        closeList();
        options.onEscape?.();
      },
    });
  });

  wrapper.appendChild(inputEl);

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
      disposables.dispose();
      wrapper.remove();
    },
  };
}
