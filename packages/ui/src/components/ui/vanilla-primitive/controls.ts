/**
 * Vanilla DOM mounts for the interactive control primitives used by imperative
 * prompt surfaces. Each mount wraps the real UI SDK primitive and exposes its
 * agent surface through the core renderer seam.
 */
import { button as buttonPrimitive } from "@ui-sdk/core/button";
import { input as inputPrimitive } from "@ui-sdk/core/input";
import { segmentedControl as segmentedControlPrimitive } from "@ui-sdk/core/segmented-control";
import { toggle as togglePrimitive } from "@ui-sdk/core/toggle";
import {
  createAttributedControl,
  mountSlot,
  type AnyState,
  type AttributeFieldOptions,
  type ControlState,
  type VanillaAttributes,
  type VanillaControl,
} from "./shared";

export interface VanillaButtonOptions extends AttributeFieldOptions {
  disabled?: boolean;
  focusableWhenDisabled?: boolean;
  type?: "button" | "submit" | "reset";
  onClick?: (event: Event | undefined, details: unknown) => void;
}

export function mountVanillaButton(
  options: VanillaButtonOptions = {},
): VanillaControl<VanillaButtonOptions> {
  const state: ControlState<VanillaButtonOptions> = { current: { ...options } };
  const element = document.createElement("button");
  return createAttributedControl(
    "button",
    element,
    state,
    (s, id) =>
      buttonPrimitive({
        id,
        disabled: s.current.disabled,
        focusableWhenDisabled: s.current.focusableWhenDisabled,
        type: s.current.type,
        action: (event: Event | undefined, details: unknown) => {
          s.current.onClick?.(event, details);
        },
      }),
    (instance, s) => {
      instance.setOptions({
        id: instance.id,
        disabled: s.current.disabled,
        focusableWhenDisabled: s.current.focusableWhenDisabled,
        type: s.current.type,
        action: (event: Event | undefined, details: unknown) => {
          s.current.onClick?.(event, details);
        },
      });
    },
  );
}

export interface VanillaToggleOptions extends AttributeFieldOptions {
  pressed?: boolean;
  defaultPressed?: boolean;
  disabled?: boolean;
  focusableWhenDisabled?: boolean;
  value?: string;
  onPressedChange?: (pressed: boolean, details: unknown) => void;
}

export function mountVanillaToggle(
  options: VanillaToggleOptions = {},
): VanillaControl<VanillaToggleOptions> {
  const state: ControlState<VanillaToggleOptions> = { current: { ...options } };
  const element = document.createElement("button");
  return createAttributedControl(
    "toggle",
    element,
    state,
    (s, id) =>
      togglePrimitive({
        id,
        pressed: s.current.pressed,
        defaultPressed: s.current.defaultPressed,
        disabled: s.current.disabled,
        focusableWhenDisabled: s.current.focusableWhenDisabled,
        value: s.current.value,
        onPressedChange: (pressed: boolean, details: unknown) => {
          s.current.onPressedChange?.(pressed, details);
        },
      }),
    (instance, s) => {
      instance.setOptions({
        id: instance.id,
        pressed: s.current.pressed,
        defaultPressed: s.current.defaultPressed,
        disabled: s.current.disabled,
        focusableWhenDisabled: s.current.focusableWhenDisabled,
        value: s.current.value,
        onPressedChange: (pressed: boolean, details: unknown) => {
          s.current.onPressedChange?.(pressed, details);
        },
      });
    },
  );
}

export interface VanillaInputOptions extends AttributeFieldOptions {
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  type?: string;
  onValueChange?: (value: string, details: unknown) => void;
}

export function mountVanillaInput(
  options: VanillaInputOptions = {},
): VanillaControl<VanillaInputOptions> {
  const state: ControlState<VanillaInputOptions> = { current: { ...options } };
  const element = document.createElement("input");
  if (state.current.type) element.setAttribute("type", state.current.type);
  const input = createAttributedControl(
    "input",
    element,
    state,
    (s, id) =>
      inputPrimitive({
        id,
        value: s.current.value,
        defaultValue: s.current.defaultValue,
        onValueChange: (value: string, details: unknown) => {
          s.current.onValueChange?.(value, details);
        },
      }),
    (instance, s) => {
      instance.setOptions({
        id: instance.id,
        value: s.current.value,
        defaultValue: s.current.defaultValue,
        onValueChange: (value: string, details: unknown) => {
          s.current.onValueChange?.(value, details);
        },
      });
    },
    (current: AnyState) => {
      const nextValue = typeof current.value === "string" ? current.value : "";
      if (element.value !== nextValue) element.value = nextValue;
    },
  );
  if (state.current.value !== undefined) element.value = state.current.value;
  return input;
}

export interface VanillaSegmentedItem {
  value: string;
  text: string;
  className?: string;
  disabled?: boolean;
}

export interface VanillaSegmentedControlOptions extends AttributeFieldOptions {
  itemClassName?: string;
  indicatorClassName?: string;
  value?: string | null;
  defaultValue?: string | null;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  form?: string;
  loop?: boolean;
  orientation?: "horizontal" | "vertical";
  items: readonly VanillaSegmentedItem[];
  onValueChange?: (value: string | null, details: unknown) => void;
}

export interface VanillaSegmentedControl
  extends VanillaControl<Omit<VanillaSegmentedControlOptions, "items">> {
  readonly element: HTMLDivElement;
  readonly items: ReadonlyMap<string, HTMLButtonElement>;
}

function inputPartElement(
  value: string,
  disabled?: boolean,
): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "radio";
  input.setAttribute("data-option-input", value);
  if (disabled) input.disabled = true;
  return input;
}

export function mountVanillaSegmentedControl(
  options: VanillaSegmentedControlOptions,
): VanillaSegmentedControl {
  const state: ControlState<VanillaSegmentedControlOptions> = {
    current: { ...options, items: [...options.items] },
  };
  const element = document.createElement("div");
  const base = createAttributedControl(
    "segmented-control",
    element,
    state,
    (s, id) =>
      segmentedControlPrimitive({
        id,
        value: s.current.value,
        defaultValue: s.current.defaultValue,
        disabled: s.current.disabled,
        readOnly: s.current.readOnly,
        required: s.current.required,
        name: s.current.name,
        form: s.current.form,
        loop: s.current.loop,
        orientation: s.current.orientation,
        onValueChange: (value: string | null, details: unknown) => {
          s.current.onValueChange?.(value, details);
        },
      }),
    (instance, s) => {
      instance.setOptions({
        id: instance.id,
        value: s.current.value,
        defaultValue: s.current.defaultValue,
        disabled: s.current.disabled,
        readOnly: s.current.readOnly,
        required: s.current.required,
        name: s.current.name,
        form: s.current.form,
        loop: s.current.loop,
        orientation: s.current.orientation,
        onValueChange: (value: string | null, details: unknown) => {
          s.current.onValueChange?.(value, details);
        },
      });
    },
  );
  const indicator = document.createElement("span");
  if (state.current.indicatorClassName) {
    indicator.className = state.current.indicatorClassName;
  }
  element.appendChild(indicator);
  const indicatorMounted = mountSlot(
    base.instance,
    "indicator",
    {},
    indicator,
    () => ({}),
  );
  const itemElements = new Map<string, HTMLButtonElement>();
  const itemCleanups = new Map<string, () => void>();
  for (const item of state.current.items) {
    const button = document.createElement("button");
    button.textContent = item.text;
    const itemClassName = item.className ?? state.current.itemClassName;
    const itemAttrs: VanillaAttributes = itemClassName
      ? { className: itemClassName }
      : {};
    element.appendChild(button);
    const hidden = inputPartElement(item.value, item.disabled);
    element.appendChild(hidden);
    const cleanupButton = mountSlot(
      base.instance,
      "item",
      { value: item.value, disabled: item.disabled },
      button,
      () => itemAttrs,
    );
    const cleanupInput = mountSlot(
      base.instance,
      "input",
      { value: item.value, disabled: item.disabled },
      hidden,
      () => ({ "aria-hidden": true, tabindex: -1 }) as VanillaAttributes,
    );
    itemCleanups.set(item.value, () => {
      cleanupButton.destroy();
      cleanupInput.destroy();
    });
    itemElements.set(item.value, button);
  }
  return {
    element,
    instance: base.instance,
    items: itemElements,
    update(next) {
      base.update(next);
    },
    setAttributes(attributes: VanillaAttributes | undefined) {
      base.setAttributes(attributes);
    },
    destroy() {
      for (const cleanup of itemCleanups.values()) cleanup();
      itemCleanups.clear();
      indicatorMounted.destroy();
      base.destroy();
    },
  };
}
