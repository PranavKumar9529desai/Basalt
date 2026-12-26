/**
 * Vanilla DOM mount for the UI SDK switch primitive: root button and thumb
 * span with full ARIA switch semantics and agent-surface parity.
 */
import { switchPrimitive } from "@ui-sdk/core/switch";
import {
  createAttributedControl,
  mountSlot,
  type AttributeFieldOptions,
  type ControlState,
  type VanillaControl,
} from "./shared";

export interface VanillaSwitchOptions extends AttributeFieldOptions {
  readonly checked?: boolean;
  readonly defaultChecked?: boolean;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly required?: boolean;
  readonly value?: string;
  readonly thumbClassName?: string;
  readonly onCheckedChange?: (checked: boolean, details: unknown) => void;
}

export interface VanillaSwitch extends VanillaControl<VanillaSwitchOptions> {
  readonly element: HTMLButtonElement;
  readonly thumbEl: HTMLSpanElement;
}

const DEFAULT_ROOT_CLASS =
  "relative inline-block h-5 w-9 shrink-0 rounded-full bg-[var(--sat-surface-3)] ring-1 ring-inset ring-[var(--sat-layout-border)] transition-colors data-[checked]:bg-[var(--sat-accent-fill)] data-[checked]:ring-transparent focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50";

const DEFAULT_THUMB_CLASS =
  "absolute top-1/2 left-0 block h-3.5 w-3.5 -translate-y-1/2 translate-x-[3px] rounded-full bg-[var(--sat-control-thumb-bg)] shadow-sm transition-transform data-[checked]:translate-x-[19px]";

function buildSwitchOptions(s: ControlState<VanillaSwitchOptions>, id: string) {
  return {
    id,
    checked: s.current.checked,
    defaultChecked: s.current.defaultChecked,
    disabled: s.current.disabled,
    readOnly: s.current.readOnly,
    required: s.current.required,
    value: s.current.value,
    onCheckedChange: (checked: boolean, details: unknown) => {
      s.current.onCheckedChange?.(checked, details);
    },
  };
}

export function mountVanillaSwitch(
  options: VanillaSwitchOptions = {},
): VanillaSwitch {
  const state: ControlState<VanillaSwitchOptions> = {
    current: {
      ...options,
      className: options.className ?? DEFAULT_ROOT_CLASS,
    },
  };
  const element = document.createElement("button");
  const base = createAttributedControl(
    "switch",
    element,
    state,
    (s, id) => switchPrimitive(buildSwitchOptions(s, id)),
    (instance, s) => {
      instance.setOptions(buildSwitchOptions(s, instance.id));
    },
  );
  const thumbEl = document.createElement("span");
  element.appendChild(thumbEl);
  const thumbMount = mountSlot(base.instance, "thumb", {}, thumbEl, () => ({
    className: state.current.thumbClassName ?? DEFAULT_THUMB_CLASS,
  }));

  return {
    element,
    thumbEl,
    instance: base.instance,
    update(next) {
      base.update(next);
      thumbMount.sync();
    },
    setAttributes(attributes) {
      base.setAttributes(attributes);
    },
    destroy() {
      thumbMount.destroy();
      base.destroy();
      element.remove();
    },
  };
}
