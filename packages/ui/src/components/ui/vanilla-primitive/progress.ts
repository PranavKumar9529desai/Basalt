/**
 * Vanilla DOM mount for the UI SDK progress primitive: root, track, and
 * indicator slots with full ARIA progressbar semantics and agent visibility.
 */
import { progress as progressPrimitive } from "@ui-sdk/core/progress";
import {
  createAttributedControl,
  mountSlot,
  type AttributeFieldOptions,
  type ControlState,
  type VanillaControl,
} from "./shared";

export interface VanillaProgressOptions extends AttributeFieldOptions {
  readonly value?: number | null;
  readonly min?: number;
  readonly max?: number;
  readonly trackClassName?: string;
  readonly indicatorClassName?: string;
}

export interface VanillaProgress extends VanillaControl<VanillaProgressOptions> {
  readonly element: HTMLDivElement;
  readonly trackEl: HTMLDivElement;
  readonly indicatorEl: HTMLDivElement;
}

const DEFAULT_ROOT_CLASS = "flex flex-col gap-1";
const DEFAULT_TRACK_CLASS =
  "h-1.5 w-full overflow-hidden rounded-full bg-[var(--sat-surface-3)]";
const DEFAULT_INDICATOR_CLASS =
  "h-full rounded-full bg-[var(--sat-accent-primary)] transition-[width] duration-150 ease-out motion-reduce:transition-none data-[indeterminate]:w-1/3 data-[indeterminate]:animate-pulse motion-reduce:animate-none";

function syncIndicatorWidth(
  indicatorEl: HTMLDivElement,
  options: VanillaProgressOptions,
): void {
  const min = options.min ?? 0;
  const max = options.max ?? 100;
  const value = options.value;
  if (value === null || value === undefined || max <= min) {
    indicatorEl.style.width = "";
    return;
  }
  const pct = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  indicatorEl.style.width = `${pct}%`;
}

export function mountVanillaProgress(
  options: VanillaProgressOptions = {},
): VanillaProgress {
  const state: ControlState<VanillaProgressOptions> = {
    current: {
      ...options,
      className: options.className ?? DEFAULT_ROOT_CLASS,
    },
  };
  const element = document.createElement("div");
  const base = createAttributedControl(
    "progress",
    element,
    state,
    (s, id) =>
      progressPrimitive({
        id,
        value: s.current.value,
        min: s.current.min,
        max: s.current.max,
      }),
    (instance, s) => {
      instance.setOptions({
        id: instance.id,
        value: s.current.value,
        min: s.current.min,
        max: s.current.max,
      });
    },
  );

  const trackEl = document.createElement("div");
  const indicatorEl = document.createElement("div");
  trackEl.appendChild(indicatorEl);
  element.appendChild(trackEl);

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
  syncIndicatorWidth(indicatorEl, state.current);

  return {
    element,
    trackEl,
    indicatorEl,
    instance: base.instance,
    update(next) {
      base.update(next);
      trackMount.sync();
      indicatorMount.sync();
      syncIndicatorWidth(indicatorEl, state.current);
    },
    setAttributes(attributes) {
      base.setAttributes(attributes);
    },
    destroy() {
      indicatorMount.destroy();
      trackMount.destroy();
      base.destroy();
    },
  };
}
