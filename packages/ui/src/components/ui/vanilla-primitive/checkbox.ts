/**
 * Vanilla DOM mount for the UI SDK checkbox primitive: root button and
 * indicator span with pure `@workspace/icons` SVG glyphs, indeterminate
 * support, and agent-surface parity.
 */
import {
  checkbox as checkboxPrimitive,
  type CheckedState,
} from "@ui-sdk/core/checkbox";
import { createIconSvg } from "@workspace/icons";
import {
  createAttributedControl,
  mountSlot,
  type AnyState,
  type AttributeFieldOptions,
  type ControlState,
  type VanillaControl,
} from "./shared";

export type { CheckedState as VanillaCheckboxCheckedState };

export interface VanillaCheckboxOptions extends AttributeFieldOptions {
  readonly checked?: CheckedState;
  readonly defaultChecked?: CheckedState;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly required?: boolean;
  readonly value?: string;
  readonly indicatorClassName?: string;
  readonly keepIndicatorMounted?: boolean;
  readonly onCheckedChange?: (checked: CheckedState, details: unknown) => void;
}

export interface VanillaCheckbox extends VanillaControl<VanillaCheckboxOptions> {
  readonly element: HTMLButtonElement;
  readonly indicatorEl: HTMLSpanElement;
}

const DEFAULT_ROOT_CLASS =
  "peer h-[18px] w-[18px] shrink-0 rounded-[4px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-colors data-[checked]:border-[var(--sat-accent-primary)] data-[checked]:bg-[var(--sat-accent-primary)] data-[indeterminate]:border-[var(--sat-accent-primary)] data-[indeterminate]:bg-[var(--sat-accent-primary)] focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50";

const DEFAULT_INDICATOR_CLASS =
  "flex items-center justify-center text-[var(--sat-text-inverse)]";

function buildCheckboxOptions(
  s: ControlState<VanillaCheckboxOptions>,
  id: string,
) {
  return {
    id,
    checked: s.current.checked,
    defaultChecked: s.current.defaultChecked,
    disabled: s.current.disabled,
    readOnly: s.current.readOnly,
    required: s.current.required,
    value: s.current.value,
    onCheckedChange: (checked: CheckedState, details: unknown) => {
      s.current.onCheckedChange?.(checked, details);
    },
  };
}

export function mountVanillaCheckbox(
  options: VanillaCheckboxOptions = {},
): VanillaCheckbox {
  const state: ControlState<VanillaCheckboxOptions> = {
    current: {
      ...options,
      className: options.className ?? DEFAULT_ROOT_CLASS,
    },
  };
  const element = document.createElement("button");
  const indicatorEl = document.createElement("span");
  let lastGlyph: "none" | "check" | "minus" = "none";

  const renderGlyph = (current: AnyState) => {
    const nextGlyph: "none" | "check" | "minus" =
      current.indeterminate === true
        ? "minus"
        : current.checked === true
          ? "check"
          : "none";
    if (nextGlyph === lastGlyph) return;
    lastGlyph = nextGlyph;
    indicatorEl.replaceChildren();
    if (nextGlyph !== "none") {
      const icon = createIconSvg(nextGlyph, { size: 12 });
      if (icon) indicatorEl.appendChild(icon);
    }
  };

  const base = createAttributedControl(
    "checkbox",
    element,
    state,
    (s, id) => checkboxPrimitive(buildCheckboxOptions(s, id)),
    (instance, s) => {
      instance.setOptions(buildCheckboxOptions(s, instance.id));
    },
    renderGlyph,
  );

  element.appendChild(indicatorEl);
  const indicatorMount = mountSlot(
    base.instance,
    "indicator",
    { keepMounted: state.current.keepIndicatorMounted },
    indicatorEl,
    () => ({
      className: state.current.indicatorClassName ?? DEFAULT_INDICATOR_CLASS,
    }),
  );

  return {
    element,
    indicatorEl,
    instance: base.instance,
    update(next) {
      base.update(next);
      indicatorMount.sync();
    },
    setAttributes(attributes) {
      base.setAttributes(attributes);
    },
    destroy() {
      indicatorMount.destroy();
      base.destroy();
    },
  };
}
