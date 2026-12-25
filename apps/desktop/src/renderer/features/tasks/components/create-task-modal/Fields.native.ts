import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaSelect,
  type VanillaButtonOptions,
  type VanillaControl,
  type VanillaInputOptions,
  type VanillaSelect,
  type VanillaSelectItem,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { cn } from "@workspace/ui/lib/utils";

import type { SelectOption } from "./options";

export const INPUT_CLASS =
  "h-[30px] w-full min-w-0 rounded-[6px] border border-[var(--sat-layout-border)] bg-transparent px-2 py-1 sat-type-default text-[var(--sat-text-primary)] outline-hidden transition-colors placeholder:text-[var(--sat-text-muted)] hover:border-[color-mix(in_oklch,var(--sat-text-muted)_45%,var(--sat-layout-border))] focus-visible:border-[var(--sat-accent-fill)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]/40 disabled:cursor-not-allowed disabled:opacity-50";

export const LABEL_CLASS =
  "sat-type-compact font-medium text-[var(--sat-text-secondary)]";

export const SELECT_TRIGGER_CLASS =
  "flex h-7 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 sat-type-compact text-[var(--sat-text-primary)] outline-hidden transition-colors hover:border-[var(--sat-text-muted)] data-[disabled]:pointer-events-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

export interface LabeledSelectOptions {
  id: string;
  label?: string;
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  disabled?: boolean;
  /** Grid classes on the wrapper — lets a row pair/layout dropdowns. */
  className?: string;
}

export interface LabeledSelectHandle {
  readonly element: HTMLDivElement;
  readonly select: VanillaSelect;
  update(next: Partial<LabeledSelectOptions>): void;
  destroy(): void;
}

function emptyOptionPlaceholder(options: readonly SelectOption[]): string {
  return options.find((option) => option.value === "")?.label ?? "Select…";
}

function toSelectItems(options: readonly SelectOption[]): VanillaSelectItem[] {
  return options.map((option) => ({
    value: option.value,
    label: option.label,
  }));
}

function createLabel(
  text: string | undefined,
  htmlFor: string,
): { element: HTMLLabelElement | null; textEl: Text | null } {
  if (text === undefined) return { element: null, textEl: null };
  const label = document.createElement("label");
  label.htmlFor = htmlFor;
  label.className = LABEL_CLASS;
  label.setAttribute("data-slot", "label");
  const textEl = document.createTextNode(text);
  label.appendChild(textEl);
  return { element: label, textEl };
}

/**
 * Native label + single-select dropdown on the vanilla select primitive
 * (keyboard navigation, typeahead and disabled state preserved).
 */
export function mountLabeledSelect(
  host: HTMLElement,
  initial: LabeledSelectOptions,
): LabeledSelectHandle {
  let current: LabeledSelectOptions = {
    ...initial,
    options: [...initial.options],
  };
  let destroyed = false;

  const element = document.createElement("div");
  element.className = cn("flex flex-col gap-1.5", current.className);
  host.appendChild(element);

  let labelElement: HTMLLabelElement | null = null;
  let labelText: Text | null = null;
  const applyLabel = (): void => {
    labelElement?.remove();
    labelElement = null;
    labelText = null;
    const created = createLabel(current.label, current.id);
    if (created.element) {
      labelElement = created.element;
      labelText = created.textEl;
      element.appendChild(labelElement);
    }
  };
  applyLabel();

  const select = mountVanillaSelect({
    id: current.id,
    value: current.value,
    placeholder: emptyOptionPlaceholder(current.options),
    disabled: current.disabled,
    ariaLabel: current.label,
    items: toSelectItems(current.options),
    triggerClassName: SELECT_TRIGGER_CLASS,
    triggerAttributes: { id: current.id },
    align: "start",
    sideOffset: 4,
    onValueChange: (next) => {
      if (next === null) return;
      select.update({
        value: next,
        placeholder: emptyOptionPlaceholder(current.options),
      });
      current.onValueChange(next);
    },
  });
  element.appendChild(select.trigger);

  return {
    element,
    select,
    update(next) {
      if (destroyed) return;
      const nextOptions = next.options ? [...next.options] : current.options;
      const previousLabel = current.label;
      current = { ...current, ...next, options: nextOptions };
      element.className = cn("flex flex-col gap-1.5", current.className);
      if (next.label !== undefined && next.label !== previousLabel) {
        if (next.label === undefined) {
          labelElement?.remove();
          labelElement = null;
          labelText = null;
        } else if (labelElement && labelText) {
          labelText.textContent = next.label;
        } else {
          applyLabel();
        }
      }
      select.update({
        value: current.value,
        placeholder: emptyOptionPlaceholder(current.options),
        disabled: current.disabled,
        ariaLabel: current.label,
        items: toSelectItems(current.options),
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      select.destroy();
      element.remove();
    },
  };
}

export interface NativeInputField {
  readonly wrapper: HTMLDivElement;
  readonly control: ReturnType<typeof mountVanillaInput>;
  update(options: {
    value?: string;
    disabled?: boolean;
    ariaLabel?: string;
  }): void;
  destroy(): void;
}

export function mountDescriptionField(
  host: HTMLElement,
  options: {
    value: string;
    onChange: (value: string) => void;
    onKeyDown?: (event: KeyboardEvent) => void;
  },
): NativeInputField {
  const wrapper = document.createElement("div");
  wrapper.className = "flex flex-col gap-1.5";
  const label = document.createElement("label");
  label.htmlFor = "task-description";
  label.className = LABEL_CLASS;
  label.setAttribute("data-slot", "label");
  label.textContent = "Description";
  const applyValue = (value: string): void => {
    options.onChange(value);
    control.update({ value });
  };
  let control!: ReturnType<typeof mountVanillaInput>;
  control = mountVanillaInput({
    id: "task-description",
    ariaLabel: "Description",
    className: INPUT_CLASS,
    value: options.value,
    attributes: { placeholder: "Task description" },
    onValueChange: (value) => {
      applyValue(value);
    },
  });
  const inputEl = control.element as HTMLInputElement;
  const onChange = (): void => applyValue(inputEl.value);
  inputEl.addEventListener("change", onChange);
  const keydownListener = options.onKeyDown
    ? (event: Event): void => options.onKeyDown?.(event as KeyboardEvent)
    : null;
  if (keydownListener) {
    control.element.addEventListener("keydown", keydownListener);
  }
  wrapper.append(label, control.element);
  host.appendChild(wrapper);
  return {
    wrapper,
    control,
    update(next) {
      control.update(next);
    },
    destroy() {
      inputEl.removeEventListener("change", onChange);
      if (keydownListener) {
        control.element.removeEventListener("keydown", keydownListener);
      }
      control.destroy();
      wrapper.remove();
    },
  };
}

export function mountDateField(
  host: HTMLElement,
  options: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  },
): NativeInputField {
  const id = `task-${options.label.toLowerCase()}`;
  const wrapper = document.createElement("div");
  wrapper.className = "flex flex-col gap-1.5";
  const label = document.createElement("label");
  label.htmlFor = id;
  label.className = LABEL_CLASS;
  label.setAttribute("data-slot", "label");
  label.textContent = options.label;
  const applyValue = (value: string): void => {
    options.onChange(value);
    control.update({ value });
  };
  let control!: ReturnType<typeof mountVanillaInput>;
  control = mountVanillaInput({
    id,
    ariaLabel: options.label,
    className: INPUT_CLASS,
    value: options.value,
    attributes: { type: "date" },
    onValueChange: (value) => {
      applyValue(value);
    },
  });
  const inputEl = control.element as HTMLInputElement;
  const onChange = (): void => applyValue(inputEl.value);
  inputEl.addEventListener("change", onChange);
  wrapper.append(label, control.element);
  host.appendChild(wrapper);
  return {
    wrapper,
    control,
    update(next) {
      control.update(next);
    },
    destroy() {
      inputEl.removeEventListener("change", onChange);
      control.destroy();
      wrapper.remove();
    },
  };
}

export interface NativeTagFieldHandle {
  readonly wrapper: HTMLDivElement;
  readonly input: VanillaControl<VanillaInputOptions>;
  update(options: { tags: readonly string[]; input: string }): void;
  destroy(): void;
}

export function mountTagField(
  host: HTMLElement,
  options: {
    tags: readonly string[];
    input: string;
    onRemove: (tag: string) => void;
    onInputChange: (value: string) => void;
    onInputKeyDown: (event: KeyboardEvent) => void;
  },
): NativeTagFieldHandle {
  let current = {
    ...options,
    tags: [...options.tags],
  };
  const wrapper = document.createElement("div");
  wrapper.className = "flex flex-col gap-1.5";
  const label = document.createElement("label");
  label.htmlFor = "task-tag-input";
  label.className = LABEL_CLASS;
  label.setAttribute("data-slot", "label");
  label.textContent = "Tags";
  const body = document.createElement("div");
  body.className = "flex flex-col gap-2";
  const chips = document.createElement("div");
  chips.className = "flex flex-wrap items-center gap-1.5";

  let chipControls: Array<VanillaControl<VanillaButtonOptions>> = [];
  const renderChips = (): void => {
    for (const control of chipControls) {
      control.destroy();
      control.element.remove();
    }
    chipControls = [];
    chips.replaceChildren();
    for (const tag of current.tags) {
      const badge = document.createElement("span");
      badge.setAttribute("data-slot", "badge");
      badge.className =
        "inline-flex items-center gap-1 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2 py-0.5 sat-type-label text-[var(--sat-text-secondary)]";
      const text = document.createElement("span");
      text.textContent = `#${tag}`;
      const remove = mountVanillaButton({
        type: "button",
        ariaLabel: `Remove tag ${tag}`,
        className:
          "inline-flex size-6 cursor-pointer items-center justify-center rounded-[min(var(--radius-md),10px)] border-0 bg-transparent p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        onClick: () => current.onRemove(tag),
      });
      const icon = createIconSvg("x", { size: 11 });
      if (icon) remove.element.appendChild(icon);
      chipControls.push(remove);
      badge.append(text, remove.element);
      chips.appendChild(badge);
    }
  };
  renderChips();

  const applyInputValue = (value: string): void => {
    current.onInputChange(value);
    input.update({ value });
  };
  let input!: ReturnType<typeof mountVanillaInput>;
  input = mountVanillaInput({
    id: "task-tag-input",
    ariaLabel: "Tags",
    className: INPUT_CLASS,
    value: current.input,
    attributes: { placeholder: "Type a tag and press Enter" },
    onValueChange: (value) => {
      applyInputValue(value);
    },
  });
  const tagInputEl = input.element as HTMLInputElement;
  const onInputChange = (): void => applyInputValue(tagInputEl.value);
  tagInputEl.addEventListener("change", onInputChange);
  const onKeyDown = (event: Event): void => {
    current.onInputKeyDown(event as KeyboardEvent);
  };
  input.element.addEventListener("keydown", onKeyDown);

  body.append(chips, input.element);
  wrapper.append(label, body);
  host.appendChild(wrapper);

  return {
    wrapper,
    input,
    update(next) {
      if (next.tags !== undefined) {
        current = { ...current, tags: [...next.tags] };
        renderChips();
      }
      if (next.input !== undefined) {
        current = { ...current, input: next.input };
        input.update({ value: next.input });
      }
    },
    destroy() {
      tagInputEl.removeEventListener("change", onInputChange);
      input.element.removeEventListener("keydown", onKeyDown);
      input.destroy();
      for (const control of chipControls) control.destroy();
      chipControls = [];
      wrapper.remove();
    },
  };
}

export interface NativeRecurrenceFieldHandle {
  wrapper: HTMLDivElement;
  presetSelect: LabeledSelectHandle;
  customInput: ReturnType<typeof mountVanillaInput>;
  customWrapper: HTMLDivElement;
  update(options: {
    preset: string;
    custom: string;
    presets: readonly SelectOption[];
  }): void;
  destroy(): void;
}

export function mountRecurrenceField(
  host: HTMLElement,
  options: {
    preset: string;
    custom: string;
    presets: readonly SelectOption[];
    onPresetChange: (value: string) => void;
    onCustomChange: (value: string) => void;
  },
): NativeRecurrenceFieldHandle {
  let current = { ...options };
  const wrapper = document.createElement("div");
  wrapper.className = "flex flex-col gap-1.5";
  host.appendChild(wrapper);

  let syncCustomVisibility: () => void = () => {};
  const presetSelect = mountLabeledSelect(wrapper, {
    id: "task-recurrence",
    label: "Recurrence",
    value: current.preset,
    options: current.presets,
    onValueChange: (value) => {
      current = { ...current, preset: value };
      syncCustomVisibility();
      current.onPresetChange(value);
    },
  });

  const customWrapper = document.createElement("div");
  wrapper.appendChild(customWrapper);
  const applyCustomValue = (value: string): void => {
    current = { ...current, custom: value };
    current.onCustomChange(value);
    customInput.update({ value });
  };
  let customInput!: ReturnType<typeof mountVanillaInput>;
  customInput = mountVanillaInput({
    id: "task-recurrence-custom",
    ariaLabel: "Custom recurrence rule",
    className: `${INPUT_CLASS} mt-1.5`,
    value: current.custom,
    attributes: { placeholder: "Custom rule, e.g. every 3 days" },
    onValueChange: (value) => {
      applyCustomValue(value);
    },
  });
  const customInputEl = customInput.element as HTMLInputElement;
  const onCustomChange = (): void => applyCustomValue(customInputEl.value);
  customInputEl.addEventListener("change", onCustomChange);
  customWrapper.appendChild(customInput.element);

  syncCustomVisibility = (): void => {
    const show = current.preset === "";
    customWrapper.hidden = !show;
    if (!show) customWrapper.style.display = "none";
    else customWrapper.style.removeProperty("display");
  };
  syncCustomVisibility();

  return {
    wrapper,
    presetSelect,
    customInput,
    customWrapper,
    update(next) {
      const previousPreset = current.preset;
      current = { ...current, ...next };
      presetSelect.update({
        value: current.preset,
        options: current.presets,
      });
      customInput.update({ value: current.custom });
      if (current.preset !== previousPreset) syncCustomVisibility();
      else syncCustomVisibility();
    },
    destroy() {
      customInputEl.removeEventListener("change", onCustomChange);
      presetSelect.destroy();
      customInput.destroy();
      wrapper.remove();
    },
  };
}
