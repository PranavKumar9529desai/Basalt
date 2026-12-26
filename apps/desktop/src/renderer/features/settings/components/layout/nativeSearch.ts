/**
 * Native Settings search field over vanilla input/button primitives
 * (ADR-0151): leading glyph, filled-only clear affordance that keeps focus,
 * filled-Escape clear, autoFocus on mount, and agent parity.
 */
import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindShow } from "@workspace/ui/lib/dom-signals";
import { DisposableStore, signal } from "@workspace/utils/pure";

export interface NativeSettingsSearchOptions {
  value: string;
  ariaLabel?: string;
  placeholder?: string;
  clearLabel?: string;
  autoFocus?: boolean;
  onValueChange: (value: string) => void;
  onEscape?: () => void;
}

export interface NativeSettingsSearchHandle {
  readonly element: HTMLElement;
  setValue(value: string): void;
  focus(): void;
  destroy(): void;
}

export function mountSettingsSearch(
  containerEl: HTMLElement,
  options: NativeSettingsSearchOptions,
): NativeSettingsSearchHandle {
  const disposables = new DisposableStore();
  const valueSig = signal(options.value);
  const clearLabel = options.clearLabel ?? "Clear search";
  let destroyed = false;

  const root = document.createElement("div");
  root.className =
    "relative flex w-full items-center rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border-subtle)] bg-[var(--sat-surface-2)] transition-colors focus-within:border-[var(--sat-layout-border)]";
  root.dataset.slot = "search-input";

  const leadingIcon = createIconSvg("search", {
    size: 13,
    className:
      "pointer-events-none absolute left-2.5 text-[var(--sat-text-muted)]",
  });
  if (leadingIcon) root.appendChild(leadingIcon);

  const emit = (next: string) => {
    if (destroyed || next === valueSig.peek()) return;
    valueSig.set(next);
    options.onValueChange(next);
  };

  const input = mountVanillaInput({
    ariaLabel: options.ariaLabel ?? "Search settings",
    value: options.value,
    className:
      "sat-type-compact h-8 w-full rounded-[var(--sat-radius-md)] bg-transparent pl-7 pr-7 text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] outline-hidden focus:outline-hidden focus-visible:ring-0",
    attributes: {
      placeholder: options.placeholder ?? "Search settings...",
      type: "text",
      autocomplete: "off",
    },
    onValueChange: (next) => {
      input.update({ value: next });
      emit(next);
    },
  });
  disposables.add(() => input.destroy());
  const inputEl = input.element as HTMLInputElement;
  root.appendChild(inputEl);

  // RTL `fireEvent.change` and programmatic change events update the same
  // signal as the primitive's native input listener.
  disposables.addEventListener(inputEl, "change", () => {
    if (inputEl.value !== valueSig.peek()) {
      emit(inputEl.value);
    }
  });

  const clearBtn = mountVanillaButton({
    type: "button",
    ariaLabel: clearLabel,
    className:
      "absolute right-1.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-full text-[var(--sat-text-muted)] transition-colors hover:text-[var(--sat-text-primary)] focus-visible:outline-hidden focus-visible:ring-0",
    onClick: () => {
      if (inputEl.value !== "") {
        input.update({ value: "" });
        inputEl.value = "";
        emit("");
      }
      inputEl.focus();
    },
  });
  clearBtn.element.tabIndex = -1;
  const clearIcon = createIconSvg("input-clear", { size: 12 });
  if (clearIcon) clearBtn.element.appendChild(clearIcon);
  disposables.add(() => clearBtn.destroy());
  disposables.addEventListener(clearBtn.element, "mousedown", (event) => {
    event.preventDefault();
  });
  disposables.addEventListener(clearBtn.element, "pointerdown", (event) => {
    event.preventDefault();
  });
  bindShow(clearBtn.element, () => valueSig.get().length > 0, disposables);
  root.appendChild(clearBtn.element);

  disposables.addEventListener(inputEl, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== "Escape") return;
    if (inputEl.value.length > 0) {
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      input.update({ value: "" });
      inputEl.value = "";
      emit("");
      inputEl.focus();
      return;
    }
    options.onEscape?.();
  });

  containerEl.appendChild(root);
  if (options.autoFocus) inputEl.focus();

  return {
    element: root,
    setValue(value: string) {
      if (value === valueSig.peek() && inputEl.value === value) return;
      valueSig.set(value);
      input.update({ value });
      inputEl.value = value;
    },
    focus() {
      inputEl.focus();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
      root.remove();
    },
  };
}
