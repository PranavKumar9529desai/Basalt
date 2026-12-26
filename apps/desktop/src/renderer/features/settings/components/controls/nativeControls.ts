/**
 * Native Vanilla TS + Signal + vanilla-primitive settings controls (ADR-0151).
 * Re-exports the heavier popover pickers so every control stays under the
 * file-size budget while callers import from one cohesive seam.
 */
import {
  mountVanillaInput,
  mountVanillaSelect,
  mountVanillaSlider,
  mountVanillaSwitch,
  mountVanillaToggle,
  type VanillaControl,
  type VanillaToggleOptions,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { bindText } from "@workspace/ui/lib/dom-signals";
import { cn } from "@workspace/ui/lib/utils";
import { DisposableStore, signal } from "@workspace/utils/pure";
import type { SettingOption } from "../../types";

export {
  mountSettingFontPicker,
  type NativeFontPickerOptions,
} from "./nativeFontPicker";
export {
  mountSettingSpellcheckLanguages,
  type NativeSpellcheckLanguagesOptions,
} from "./nativeSpellcheckLanguages";

export interface NativeControlHandle<T> {
  readonly element: HTMLElement;
  setValue(value: T): void;
  setDisabled(disabled: boolean): void;
  destroy(): void;
}

const INPUT_DEBOUNCE_MS = 300;

export interface NativeToggleOptions {
  checked: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  onCheckedChange: (checked: boolean) => void;
}

export function mountSettingToggle(
  options: NativeToggleOptions,
): NativeControlHandle<boolean> {
  const sw = mountVanillaSwitch({
    checked: options.checked,
    disabled: options.disabled,
    ariaLabel: options.ariaLabel,
    ...(options.className ? { className: options.className } : {}),
    attributes: options.ariaLabelledBy
      ? { "aria-labelledby": options.ariaLabelledBy }
      : undefined,
    onCheckedChange: (next) => options.onCheckedChange(next),
  });

  return {
    element: sw.element,
    setValue(checked) {
      sw.update({ checked });
    },
    setDisabled(disabled) {
      sw.update({ disabled });
    },
    destroy() {
      sw.destroy();
    },
  };
}

export interface NativeDropdownOptions {
  value: string;
  options: readonly SettingOption[];
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  container?: HTMLElement;
  onValueChange: (value: string) => void;
}

export function mountSettingDropdown(
  options: NativeDropdownOptions,
): NativeControlHandle<string> {
  let open = false;
  const select = mountVanillaSelect({
    value: options.value,
    open: false,
    disabled: options.disabled,
    ariaLabel: options.ariaLabel,
    ariaLabelledBy: options.ariaLabelledBy,
    triggerClassName: cn(
      "flex h-7 min-w-[140px] max-w-[240px] cursor-pointer items-center justify-between gap-1.5 rounded-[6px] border border-transparent bg-transparent px-2 sat-type-body text-[var(--sat-text-primary)] outline-hidden transition-colors hover:bg-[var(--sat-wash-hover)] data-[state=open]:bg-[var(--sat-wash-hover)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
      options.className,
    ),
    container: options.container,
    items: options.options.map((opt) => ({
      value: opt.value,
      label: opt.label,
    })),
    onValueChange: (next) => {
      if (next !== null) {
        select.update({ value: next });
        options.onValueChange(next);
      }
    },
    onOpenChange: (nextOpen) => {
      open = nextOpen;
      select.setOpen(open);
    },
  });

  return {
    element: select.trigger,
    setValue(value) {
      select.update({ value });
    },
    setDisabled(disabled) {
      select.update({ disabled });
    },
    destroy() {
      select.destroy();
    },
  };
}

export interface NativeSliderOptions {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  onValueChange: (value: number) => void;
}

export function mountSettingSlider(
  options: NativeSliderOptions,
): NativeControlHandle<number> {
  const disposables = new DisposableStore();
  const readoutValue = signal(options.value);
  const unit = options.unit ?? "";
  let disabled = Boolean(options.disabled);

  const wrapper = document.createElement("div");
  const syncWrapperClass = () => {
    wrapper.className = cn(
      "flex items-center gap-3 w-[160px]",
      disabled && "opacity-50 pointer-events-none",
      options.className,
    );
  };
  syncWrapperClass();

  const slider = mountVanillaSlider({
    value: options.value,
    min: options.min,
    max: options.max,
    step: options.step ?? 1,
    disabled,
    thumbLabel: options.ariaLabel,
    thumbLabelledBy: options.ariaLabelledBy,
    className: "flex-1",
    onValueChange: (next) => {
      readoutValue.set(next);
      slider.update({ value: next });
      options.onValueChange(next);
    },
  });

  const readout = document.createElement("span");
  readout.className =
    "w-8 text-right sat-type-compact font-mono text-[var(--sat-text-muted)] shrink-0 tabular-nums";
  bindText(readout, () => `${readoutValue.get()}${unit}`, disposables);

  wrapper.append(slider.element, readout);

  return {
    element: wrapper,
    setValue(value) {
      readoutValue.set(value);
      slider.update({ value });
    },
    setDisabled(nextDisabled) {
      disabled = nextDisabled;
      syncWrapperClass();
      slider.update({ disabled: nextDisabled });
    },
    destroy() {
      disposables.dispose();
      slider.destroy();
      wrapper.remove();
    },
  };
}

export interface NativeColorOptions {
  value: string;
  options: readonly SettingOption[];
  disabled?: boolean;
  className?: string;
  onValueChange: (value: string) => void;
}

export function mountSettingColor(
  options: NativeColorOptions,
): NativeControlHandle<string> {
  let currentValue = options.value;
  let disabled = Boolean(options.disabled);
  const wrapper = document.createElement("div");
  const syncWrapperClass = () => {
    wrapper.className = cn(
      "flex items-center gap-1.5",
      disabled && "opacity-50 pointer-events-none",
      options.className,
    );
  };
  syncWrapperClass();

  const swatches: Array<{
    value: string;
    label: string;
    control: VanillaControl<VanillaToggleOptions>;
  }> = [];

  const swatchBackground = (value: string): string => {
    const trimmed = value.trim();
    return /^(?:#|rgb\(|rgba\(|hsl\(|hsla\(|oklch\(|var\()/i.test(trimmed)
      ? trimmed
      : "var(--sat-surface-3)";
  };

  const swatchClass = (active: boolean) =>
    cn(
      "h-6 w-6 rounded-full cursor-pointer transition-transform focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--sat-accent-primary)]",
      active
        ? "scale-110 ring-2 ring-[var(--sat-accent-primary)] ring-offset-2 ring-offset-[var(--sat-surface-2)]"
        : "ring-1 ring-inset ring-[var(--sat-layout-border)] hover:scale-105",
    );

  const syncSwatches = () => {
    for (const entry of swatches) {
      const active = entry.value.toLowerCase() === currentValue.toLowerCase();
      entry.control.update({
        pressed: active,
        disabled,
        className: swatchClass(active),
        attributes: {
          style: { backgroundColor: swatchBackground(entry.value) },
          "data-color-swatch": entry.value,
        },
      });
    }
  };

  for (const option of options.options) {
    const active = option.value.toLowerCase() === currentValue.toLowerCase();
    const control = mountVanillaToggle({
      ariaLabel: `Accent color: ${option.label}`,
      pressed: active,
      disabled,
      className: swatchClass(active),
      attributes: {
        style: { backgroundColor: swatchBackground(option.value) },
        "data-color-swatch": option.value,
      },
      onPressedChange: () => {
        currentValue = option.value;
        syncSwatches();
        options.onValueChange(option.value);
      },
    });
    swatches.push({ value: option.value, label: option.label, control });
    wrapper.appendChild(control.element);
  }

  return {
    element: wrapper,
    setValue(value) {
      currentValue = value;
      syncSwatches();
    },
    setDisabled(nextDisabled) {
      disabled = nextDisabled;
      syncWrapperClass();
      syncSwatches();
    },
    destroy() {
      for (const entry of swatches) entry.control.destroy();
      swatches.length = 0;
      wrapper.remove();
    },
  };
}

export interface NativeInputOptions {
  value: string;
  placeholder?: string;
  type?: "text" | "number";
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  onValueChange: (value: string) => void;
}

export function mountSettingInput(
  options: NativeInputOptions,
): NativeControlHandle<string> {
  const disposables = new DisposableStore();
  let committed = options.value;
  let draft = options.value;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  const commit = (next: string) => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    committed = next;
    options.onValueChange(next);
  };

  const buildAttrs = () => {
    const attrs: Record<string, string | number | boolean | undefined> = {};
    if (options.placeholder !== undefined) attrs.placeholder = options.placeholder;
    if (options.min !== undefined) attrs.min = options.min;
    if (options.max !== undefined) attrs.max = options.max;
    if (options.step !== undefined) attrs.step = options.step;
    if (options.ariaLabelledBy) attrs["aria-labelledby"] = options.ariaLabelledBy;
    if (options.disabled) attrs.disabled = true;
    return attrs;
  };

  const input = mountVanillaInput({
    type: options.type ?? "text",
    value: options.value,
    ariaLabel: options.ariaLabel,
    className: cn(
      "h-8 w-[160px] sat-type-body rounded-[6px] border border-[var(--sat-layout-border-subtle)] bg-transparent px-2 text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
      options.className,
    ),
    attributes: buildAttrs(),
    onValueChange: (next) => {
      draft = next;
      input.update({ value: next });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        commit(next);
      }, INPUT_DEBOUNCE_MS);
    },
  });

  const inputEl = input.element as HTMLInputElement;
  disposables.addEventListener(inputEl, "blur", () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (draft !== committed) commit(draft);
  });

  return {
    element: inputEl,
    setValue(value) {
      if (value === committed) return;
      committed = value;
      draft = value;
      input.update({ value });
    },
    setDisabled(disabled) {
      inputEl.disabled = disabled;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (draft !== committed) {
        committed = draft;
        options.onValueChange(draft);
      }
      disposables.dispose();
      input.destroy();
    },
  };
}
