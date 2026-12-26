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
  type MountedSlot,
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
    {
      rootSlotProps: (s) => ({
        disabled: Boolean(s.current.disabled),
        readOnly: Boolean(s.current.readOnly),
        required: Boolean(s.current.required),
      }),
      derivedAttributes: (s) => {
        const attributes: VanillaAttributes = {};
        if (s.current.disabled) attributes.disabled = true;
        if (s.current.readOnly) attributes.readonly = true;
        if (s.current.required) attributes.required = true;
        if (s.current.type) attributes.type = s.current.type;
        return attributes;
      },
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
  extends VanillaControl<VanillaSegmentedControlOptions> {
  readonly element: HTMLDivElement;
  readonly items: ReadonlyMap<string, HTMLButtonElement>;
}

interface SegmentedItemRecord {
  item: VanillaSegmentedItem;
  button: HTMLButtonElement;
  input: HTMLInputElement;
  buttonMount: MountedSlot;
  inputMount: MountedSlot;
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

/**
 * Mounts a segmented control. Unlike a recreate-only contract, `update`
 * accepts a new `items` array: entries are reconciled by `value` (existing
 * buttons/inputs are reused, new values mount, removed values unmount), so
 * item text, disabled state, class and order can change without recreation.
 */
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
  const records = new Map<string, SegmentedItemRecord>();

  const mountItem = (record: SegmentedItemRecord) => {
    const props = {
      value: record.item.value,
      disabled: record.item.disabled,
    };
    record.buttonMount = mountSlot(
      base.instance,
      "item",
      props,
      record.button,
      () => {
        const className = record.item.className ?? state.current.itemClassName;
        return className ? { className } : {};
      },
    );
    record.inputMount = mountSlot(
      base.instance,
      "input",
      props,
      record.input,
      () => ({ "aria-hidden": true, tabindex: -1 }) as VanillaAttributes,
    );
  };

  const createItem = (item: VanillaSegmentedItem): SegmentedItemRecord => {
    const button = document.createElement("button");
    button.textContent = item.text;
    const input = inputPartElement(item.value, item.disabled);
    const record: SegmentedItemRecord = {
      item: { ...item },
      button,
      input,
      buttonMount: indicatorMounted,
      inputMount: indicatorMounted,
    };
    mountItem(record);
    return record;
  };

  const reconcileItems = (nextItems: readonly VanillaSegmentedItem[]) => {
    const seen = new Set<string>();
    for (const item of nextItems) {
      if (seen.has(item.value)) {
        throw new Error(
          `Duplicate segmented control item value: ${item.value}`,
        );
      }
      seen.add(item.value);
    }
    const ordered: SegmentedItemRecord[] = [];
    for (const item of nextItems) {
      let record = records.get(item.value);
      if (!record) {
        record = createItem(item);
        records.set(item.value, record);
      } else {
        const previous = record.item;
        const disabledChanged = previous.disabled !== item.disabled;
        record.item = { ...item };
        if (previous.text !== item.text) record.button.textContent = item.text;
        if (disabledChanged) {
          record.buttonMount.destroy();
          record.inputMount.destroy();
          record.input.disabled = Boolean(item.disabled);
          mountItem(record);
        } else {
          record.buttonMount.sync();
          record.inputMount.sync();
        }
      }
      ordered.push(record);
    }
    for (const [value, record] of records) {
      if (seen.has(value)) continue;
      records.delete(value);
      itemElements.delete(value);
      record.buttonMount.destroy();
      record.inputMount.destroy();
      record.button.remove();
      record.input.remove();
    }
    itemElements.clear();
    for (const record of ordered) {
      itemElements.set(record.item.value, record.button);
    }
    let cursor = indicator.nextSibling;
    for (const record of ordered) {
      for (const node of [record.button, record.input]) {
        if (node === cursor) {
          cursor = cursor.nextSibling;
        } else {
          element.insertBefore(node, cursor);
        }
      }
    }
  };

  reconcileItems(state.current.items);
  let lastIndicatorClassName = state.current.indicatorClassName;

  return {
    element,
    instance: base.instance,
    items: itemElements,
    update(next) {
      const nextItems =
        next.items === undefined ? undefined : [...next.items];
      base.update(nextItems ? { ...next, items: nextItems } : next);
      if (nextItems) reconcileItems(state.current.items);
      if (state.current.indicatorClassName !== lastIndicatorClassName) {
        lastIndicatorClassName = state.current.indicatorClassName;
        indicator.className = lastIndicatorClassName ?? "";
      }
    },
    setAttributes(attributes: VanillaAttributes | undefined) {
      base.setAttributes(attributes);
    },
    destroy() {
      for (const record of records.values()) {
        record.buttonMount.destroy();
        record.inputMount.destroy();
      }
      records.clear();
      itemElements.clear();
      indicatorMounted.destroy();
      base.destroy();
    },
  };
}
