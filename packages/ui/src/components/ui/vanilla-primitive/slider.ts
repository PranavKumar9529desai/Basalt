/**
 * Vanilla DOM mount for the UI SDK slider primitive: root, control, track,
 * indicator, thumb, and native range thumb-input slots with live value updates,
 * commit-on-release, keyboard stepping, and agent-surface parity.
 */
import { slider as sliderPrimitive } from "@ui-sdk/core/slider";
import {
  createAttributedControl,
  mergeAttributes,
  mountSlot,
  type AttributeFieldOptions,
  type ControlState,
  type VanillaAttributes,
  type VanillaControl,
} from "./shared";

export interface VanillaSliderOptions extends AttributeFieldOptions {
  readonly value?: number;
  readonly defaultValue?: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly largeStep?: number;
  readonly orientation?: "horizontal" | "vertical";
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly required?: boolean;
  readonly thumbLabel?: string;
  readonly thumbLabelledBy?: string;
  readonly controlClassName?: string;
  readonly trackClassName?: string;
  readonly indicatorClassName?: string;
  readonly thumbClassName?: string;
  readonly onValueChange?: (value: number, details: unknown) => void;
  readonly onValueCommit?: (value: number, details: unknown) => void;
}

export interface VanillaSlider extends VanillaControl<VanillaSliderOptions> {
  readonly element: HTMLDivElement;
  readonly controlEl: HTMLDivElement;
  readonly trackEl: HTMLDivElement;
  readonly indicatorEl: HTMLDivElement;
  readonly thumbEl: HTMLDivElement;
  readonly thumbInputEl: HTMLInputElement;
}

const DEFAULT_ROOT_CLASS =
  "relative flex w-full touch-none select-none items-center";
const DEFAULT_CONTROL_CLASS = "relative flex h-5 w-full items-center";
const DEFAULT_TRACK_CLASS =
  "relative h-1 w-full rounded-full bg-[var(--sat-surface-3)]";
const DEFAULT_INDICATOR_CLASS =
  "absolute inset-y-0 rounded-full bg-[var(--sat-accent-fill)]";
const DEFAULT_THUMB_CLASS =
  "block h-3.5 w-3.5 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-control-thumb-bg)] shadow-[var(--sat-shadow-md)] transition-transform hover:scale-110 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--sat-accent-primary)] has-[:focus-visible]:outline-hidden";

function buildSliderOptions(
  s: ControlState<VanillaSliderOptions>,
  id: string,
) {
  return {
    id,
    value: s.current.value,
    defaultValue: s.current.defaultValue,
    min: s.current.min,
    max: s.current.max,
    step: s.current.step,
    largeStep: s.current.largeStep,
    orientation: s.current.orientation,
    disabled: s.current.disabled,
    readOnly: s.current.readOnly,
    required: s.current.required,
    onValueChange: (next: number | number[], details: unknown) => {
      const value = Array.isArray(next) ? (next[0] ?? 0) : next;
      s.current.onValueChange?.(value, details);
    },
    onValueCommit: (next: number | number[], details: unknown) => {
      const value = Array.isArray(next) ? (next[0] ?? 0) : next;
      s.current.onValueCommit?.(value, details);
    },
  };
}

export function mountVanillaSlider(
  options: VanillaSliderOptions = {},
): VanillaSlider {
  const { ariaLabel, thumbLabel, thumbLabelledBy, ...rest } = options;
  const state: ControlState<VanillaSliderOptions> = {
    current: {
      thumbLabel: thumbLabel ?? ariaLabel,
      thumbLabelledBy,
      ...rest,
      className: rest.className ?? DEFAULT_ROOT_CLASS,
    },
  };
  const element = document.createElement("div");
  const base = createAttributedControl(
    "slider",
    element,
    state,
    (s, id) => sliderPrimitive(buildSliderOptions(s, id)),
    (instance, s) => {
      instance.setOptions(buildSliderOptions(s, instance.id));
    },
  );

  const controlEl = document.createElement("div");
  const trackEl = document.createElement("div");
  const indicatorEl = document.createElement("div");
  const thumbEl = document.createElement("div");
  const thumbInputEl = document.createElement("input");
  thumbInputEl.type = "range";

  thumbEl.appendChild(thumbInputEl);
  trackEl.append(indicatorEl, thumbEl);
  controlEl.appendChild(trackEl);
  element.appendChild(controlEl);

  const controlMount = mountSlot(base.instance, "control", {}, controlEl, () => ({
    className: state.current.controlClassName ?? DEFAULT_CONTROL_CLASS,
  }));
  const trackMount = mountSlot(base.instance, "track", {}, trackEl, () => ({
    className: state.current.trackClassName ?? DEFAULT_TRACK_CLASS,
  }));
  const indicatorMount = mountSlot(
    base.instance,
    "indicator",
    {},
    indicatorEl,
    () => ({
      className: state.current.indicatorClassName ?? DEFAULT_INDICATOR_CLASS,
    }),
  );
  const thumbMount = mountSlot(base.instance, "thumb", { index: 0 }, thumbEl, () => ({
    className: state.current.thumbClassName ?? DEFAULT_THUMB_CLASS,
  }));
  const thumbInputMount = mountSlot(
    base.instance,
    "thumb-input",
    { index: 0 },
    thumbInputEl,
    () => {
      const attrs: VanillaAttributes = {};
      if (state.current.thumbLabel) {
        attrs["aria-label"] = state.current.thumbLabel;
      }
      if (state.current.thumbLabelledBy) {
        attrs["aria-labelledby"] = state.current.thumbLabelledBy;
      }
      return mergeAttributes(attrs, undefined);
    },
  );

  return {
    element,
    controlEl,
    trackEl,
    indicatorEl,
    thumbEl,
    thumbInputEl,
    instance: base.instance,
    update(next) {
      const normalized =
        next.ariaLabel !== undefined && next.thumbLabel === undefined
          ? { ...next, ariaLabel: undefined, thumbLabel: next.ariaLabel }
          : next;
      base.update(normalized);
      controlMount.sync();
      trackMount.sync();
      indicatorMount.sync();
      thumbMount.sync();
      thumbInputMount.sync();
    },
    setAttributes(attributes) {
      base.setAttributes(attributes);
    },
    destroy() {
      thumbInputMount.destroy();
      thumbMount.destroy();
      indicatorMount.destroy();
      trackMount.destroy();
      controlMount.destroy();
      base.destroy();
    },
  };
}
