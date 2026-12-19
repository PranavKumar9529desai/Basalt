/**
 * Vanilla DOM mounts for the UI SDK primitives used by imperative surfaces.
 *
 * Each mount creates the real vendor primitive instance, binds its part with
 * the core renderer seam, and keeps the DOM attributes current from the
 * primitive store. Agent discovery, state and actions therefore come from the
 * component's own interface instead of a hand-rolled descriptor.
 */
import type { Part, PrimitiveInstance } from "@ui-sdk/core";
import { button as buttonPrimitive } from "@ui-sdk/core/button";
import { dialog as dialogPrimitive } from "@ui-sdk/core/dialog";
import { input as inputPrimitive } from "@ui-sdk/core/input";
import { segmentedControl as segmentedControlPrimitive } from "@ui-sdk/core/segmented-control";
import { toggle as togglePrimitive } from "@ui-sdk/core/toggle";
import {
  attrs,
  present,
  ref,
  subscribe,
  takeOwnId,
} from "@ui-sdk/core/renderer";

export type VanillaAttrValue = string | number | boolean | null | undefined;
export type VanillaAttributes = Record<string, VanillaAttrValue>;

type AnyState = Record<string, unknown>;

const AUTHOR_OWNED = new Set([
  "aria-label",
  "aria-labelledby",
  "aria-description",
  "title",
  "autocomplete",
  "autocapitalize",
  "autocorrect",
  "spellcheck",
  "inputmode",
  "enterkeyhint",
]);

let nextControlId = 0;

function controlId(prefix: string, explicit?: string): string {
  if (explicit) return explicit;
  nextControlId += 1;
  return `ui-sdk-vanilla-${prefix}-${nextControlId}`;
}

function applyHtmlAttribute(el: HTMLElement, name: string, value: VanillaAttrValue): void {
  if (name === "className") {
    if (value === null || value === undefined || value === false) el.removeAttribute("class");
    else el.setAttribute("class", String(value));
    return;
  }
  if (value === null || value === undefined || value === false) {
    el.removeAttribute(name);
    return;
  }
  if (name.startsWith("aria-") && typeof value === "boolean") {
    el.setAttribute(name, String(value));
    return;
  }
  if (value === true) {
    el.setAttribute(name, "");
  } else {
    el.setAttribute(name, String(value));
  }
}

function applyHtmlAttributes(el: HTMLElement, attributes: VanillaAttributes | undefined): void {
  if (!attributes) return;
  for (const [name, value] of Object.entries(attributes)) {
    applyHtmlAttribute(el, name, value);
  }
}

interface MountedSlot {
  part: Part;
  state: () => AnyState;
  sync: () => void;
  destroy: () => void;
}

function mountSlot(
  instance: PrimitiveInstance,
  slot: string,
  slotProps: Record<string, unknown>,
  element: HTMLElement,
  attributes: VanillaAttributes | undefined,
  onState?: (state: AnyState) => void,
): MountedSlot {
  const part = instance.part(slot, slotProps);
  takeOwnId(part, attributes?.id);
  let previousSlotAttrs = new Set<string>();
  const sync = () => {
    const state = instance.get() as AnyState;
    const nextAttrs = attrs(part, slotProps, state) as Record<string, VanillaAttrValue>;
    const keys = new Set([...previousSlotAttrs, ...Object.keys(nextAttrs)]);
    for (const name of keys) {
      const value = nextAttrs[name];
      if (value === undefined) {
        if (attributes && name in attributes) continue;
        element.removeAttribute(name);
      } else {
        if (AUTHOR_OWNED.has(name) && attributes?.[name] != null) continue;
        if (name === "style") {
          element.setAttribute("style", String(value));
        } else {
          element.setAttribute(name, String(value));
        }
      }
    }
    previousSlotAttrs = new Set(Object.keys(nextAttrs));
    applyHtmlAttributes(element, attributes);
    onState?.(state);
  };
  sync();
  const bindElement = ref(part, { by: "core" });
  bindElement(element);
  const unsubscribe = subscribe(part, sync);
  return {
    part,
    state: () => instance.get() as AnyState,
    sync,
    destroy: () => {
      unsubscribe();
      bindElement(null);
    },
  };
}

function mergeAttributes(
  base: VanillaAttributes | undefined,
  extra: VanillaAttributes | undefined,
): VanillaAttributes | undefined {
  if (!base) return extra;
  if (!extra) return base;
  return { ...base, ...extra };
}

export interface VanillaButtonOptions {
  id?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  focusableWhenDisabled?: boolean;
  type?: "button" | "submit" | "reset";
  attributes?: VanillaAttributes;
  onClick?: (event: Event | undefined, details: unknown) => void;
}

export interface VanillaControl<Options> {
  readonly element: HTMLButtonElement | HTMLInputElement | HTMLDivElement;
  readonly instance: PrimitiveInstance;
  update(next: Partial<Options>): void;
  setAttributes(attributes: VanillaAttributes | undefined): void;
  destroy(): void;
}

export function mountVanillaButton(options: VanillaButtonOptions = {}): VanillaControl<VanillaButtonOptions> {
  let current: VanillaButtonOptions = { ...options };
  const element = document.createElement("button");
  let attributes: VanillaAttributes | undefined = mergeAttributes(
    current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
    mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
  );
  if (current.id) attributes = { ...attributes, id: current.id };
  const instance = buttonPrimitive({
    id: controlId("button", current.id),
    disabled: current.disabled,
    focusableWhenDisabled: current.focusableWhenDisabled,
    type: current.type,
    action: (event: Event | undefined, details: unknown) => {
      current.onClick?.(event, details);
    },
  });
  const mounted = mountSlot(instance, "root", {}, element, attributes);
  return {
    element,
    instance,
    update(next) {
      current = { ...current, ...next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
      instance.setOptions({
        id: instance.id,
        disabled: current.disabled,
        focusableWhenDisabled: current.focusableWhenDisabled,
        type: current.type,
        action: (event: Event | undefined, details: unknown) => {
          current.onClick?.(event, details);
        },
      });
    },
    setAttributes(next) {
      current = { ...current, attributes: next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
    },
    destroy() {
      mounted.destroy();
      instance.destroy();
    },
  };
}

export interface VanillaToggleOptions {
  id?: string;
  className?: string;
  ariaLabel?: string;
  pressed?: boolean;
  defaultPressed?: boolean;
  disabled?: boolean;
  focusableWhenDisabled?: boolean;
  value?: string;
  attributes?: VanillaAttributes;
  onPressedChange?: (pressed: boolean, details: unknown) => void;
}

export function mountVanillaToggle(options: VanillaToggleOptions = {}): VanillaControl<VanillaToggleOptions> {
  let current: VanillaToggleOptions = { ...options };
  const element = document.createElement("button");
  let attributes: VanillaAttributes | undefined = mergeAttributes(
    current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
    mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
  );
  if (current.id) attributes = { ...attributes, id: current.id };
  const instance = togglePrimitive({
    id: controlId("toggle", current.id),
    pressed: current.pressed,
    defaultPressed: current.defaultPressed,
    disabled: current.disabled,
    focusableWhenDisabled: current.focusableWhenDisabled,
    value: current.value,
    onPressedChange: (pressed: boolean, details: unknown) => {
      current.onPressedChange?.(pressed, details);
    },
  });
  const mounted = mountSlot(instance, "root", {}, element, attributes);
  return {
    element,
    instance,
    update(next) {
      current = { ...current, ...next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
      instance.setOptions({
        id: instance.id,
        pressed: current.pressed,
        defaultPressed: current.defaultPressed,
        disabled: current.disabled,
        focusableWhenDisabled: current.focusableWhenDisabled,
        value: current.value,
        onPressedChange: (pressed: boolean, details: unknown) => {
          current.onPressedChange?.(pressed, details);
        },
      });
    },
    setAttributes(next) {
      current = { ...current, attributes: next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
    },
    destroy() {
      mounted.destroy();
      instance.destroy();
    },
  };
}

export interface VanillaInputOptions {
  id?: string;
  className?: string;
  ariaLabel?: string;
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  type?: string;
  attributes?: VanillaAttributes;
  onValueChange?: (value: string, details: unknown) => void;
}

export function mountVanillaInput(options: VanillaInputOptions = {}): VanillaControl<VanillaInputOptions> {
  let current: VanillaInputOptions = { ...options };
  const element = document.createElement("input");
  if (current.type) element.setAttribute("type", current.type);
  let attributes: VanillaAttributes | undefined = mergeAttributes(
    current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
    mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
  );
  if (current.id) attributes = { ...attributes, id: current.id };
  const instance = inputPrimitive({
    id: controlId("input", current.id),
    value: current.value,
    defaultValue: current.defaultValue,
    onValueChange: (value: string, details: unknown) => {
      current.onValueChange?.(value, details);
    },
  });
  const mounted = mountSlot(
    instance,
    "root",
    {},
    element,
    attributes,
    (state) => {
      const nextValue = typeof state.value === "string" ? state.value : "";
      if (element.value !== nextValue) element.value = nextValue;
    },
  );
  if (current.value !== undefined) element.value = current.value;
  return {
    element,
    instance,
    update(next) {
      current = { ...current, ...next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
      instance.setOptions({
        id: instance.id,
        value: current.value,
        defaultValue: current.defaultValue,
        onValueChange: (value: string, details: unknown) => {
          current.onValueChange?.(value, details);
        },
      });
    },
    setAttributes(next) {
      current = { ...current, attributes: next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
    },
    destroy() {
      mounted.destroy();
      instance.destroy();
    },
  };
}

export interface VanillaSegmentedItem {
  value: string;
  text: string;
  className?: string;
  disabled?: boolean;
}

export interface VanillaSegmentedControlOptions {
  id?: string;
  className?: string;
  ariaLabel?: string;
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
  attributes?: VanillaAttributes;
  onValueChange?: (value: string | null, details: unknown) => void;
}

export interface VanillaSegmentedControl
  extends VanillaControl<Omit<VanillaSegmentedControlOptions, "items">> {
  readonly element: HTMLDivElement;
  readonly items: ReadonlyMap<string, HTMLButtonElement>;
}

function inputPartElement(value: string, disabled?: boolean): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "radio";
  input.setAttribute("data-option-input", value);
  if (disabled) input.disabled = true;
  return input;
}

export function mountVanillaSegmentedControl(
  options: VanillaSegmentedControlOptions,
): VanillaSegmentedControl {
  let current: VanillaSegmentedControlOptions = { ...options, items: [...options.items] };
  const element = document.createElement("div");
  let attributes: VanillaAttributes | undefined = mergeAttributes(
    current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
    mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
  );
  if (current.id) attributes = { ...attributes, id: current.id };
  const instance = segmentedControlPrimitive({
    id: controlId("segmented-control", current.id),
    value: current.value,
    defaultValue: current.defaultValue,
    disabled: current.disabled,
    readOnly: current.readOnly,
    required: current.required,
    name: current.name,
    form: current.form,
    loop: current.loop,
    orientation: current.orientation,
    onValueChange: (value: string | null, details: unknown) => {
      current.onValueChange?.(value, details);
    },
  });
  const mounted = mountSlot(instance, "root", {}, element, attributes);
  const indicator = document.createElement("span");
  if (current.indicatorClassName) indicator.className = current.indicatorClassName;
  element.appendChild(indicator);
  const indicatorMounted = mountSlot(instance, "indicator", {}, indicator, {});
  const itemElements = new Map<string, HTMLButtonElement>();
  const itemCleanups = new Map<string, () => void>();
  for (const item of current.items) {
    const button = document.createElement("button");
    button.textContent = item.text;
    const itemClassName = item.className ?? current.itemClassName;
    const itemAttrs: VanillaAttributes = itemClassName
      ? { className: itemClassName }
      : {};
    element.appendChild(button);
    const hidden = inputPartElement(item.value, item.disabled);
    element.appendChild(hidden);
    const cleanupButton = mountSlot(
      instance,
      "item",
      { value: item.value, disabled: item.disabled },
      button,
      itemAttrs,
    );
    const cleanupInput = mountSlot(
      instance,
      "input",
      { value: item.value, disabled: item.disabled },
      hidden,
      { "aria-hidden": true, tabindex: -1 },
    );
    itemCleanups.set(item.value, () => {
      cleanupButton.destroy();
      cleanupInput.destroy();
    });
    itemElements.set(item.value, button);
  }
  return {
    element,
    instance,
    items: itemElements,
    update(next) {
      current = { ...current, ...next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
      instance.setOptions({
        id: instance.id,
        value: current.value,
        defaultValue: current.defaultValue,
        disabled: current.disabled,
        readOnly: current.readOnly,
        required: current.required,
        name: current.name,
        form: current.form,
        loop: current.loop,
        orientation: current.orientation,
        onValueChange: (value: string | null, details: unknown) => {
          current.onValueChange?.(value, details);
        },
      });
    },
    setAttributes(next) {
      current = { ...current, attributes: next };
      attributes = mergeAttributes(
        current.ariaLabel ? { "aria-label": current.ariaLabel } : undefined,
        mergeAttributes(current.className ? { className: current.className } : undefined, current.attributes),
      );
      if (current.id) attributes = { ...attributes, id: current.id };
      mounted.sync();
    },
    destroy() {
      for (const cleanup of itemCleanups.values()) cleanup();
      itemCleanups.clear();
      indicatorMounted.destroy();
      mounted.destroy();
      instance.destroy();
    },
  };
}

export interface VanillaDialogOptions {
  id?: string;
  open?: boolean;
  modal?: boolean | "trap-focus";
  className?: string;
  overlayClassName?: string;
  contentAttributes?: VanillaAttributes;
  overlayAttributes?: VanillaAttributes;
  initialFocus?: string;
  finalFocus?: string;
  keepMounted?: boolean;
  onOpenChange?: (open: boolean, details: unknown) => void;
  onOpenChangeComplete?: (open: boolean) => void;
}

export interface VanillaDialog {
  readonly instance: PrimitiveInstance;
  readonly content: HTMLDivElement[];
  readonly backdrop: HTMLDivElement[];
  setOpen(open: boolean): void;
  update(next: Partial<VanillaDialogOptions>): void;
  destroy(): void;
}

export function mountVanillaDialog(options: VanillaDialogOptions = {}): VanillaDialog {
  let current: VanillaDialogOptions = { ...options };
  const instance = dialogPrimitive({
    id: controlId("dialog", current.id),
    open: current.open,
    modal: current.modal ?? true,
    onOpenChange: (open: boolean, details: unknown) => {
      current.onOpenChange?.(open, details);
    },
    onOpenChangeComplete: current.onOpenChangeComplete,
  });
  let backdropEl: HTMLDivElement | null = null;
  let contentEl: HTMLDivElement | null = null;
  let backdropCleanup: (() => void) | null = null;
  let contentCleanup: (() => void) | null = null;
  const syncPresence = () => {
    const state = instance.get() as AnyState;
    const backdropPart = instance.part("backdrop", {});
    const showBackdrop = present(backdropPart, {}, state);
    const contentPart = instance.part(
      "content",
      {
        initialFocus: current.initialFocus,
        finalFocus: current.finalFocus,
        keepMounted: current.keepMounted,
      },
    );
    const showContent = present(contentPart, {
      initialFocus: current.initialFocus,
      finalFocus: current.finalFocus,
      keepMounted: current.keepMounted,
    }, state);
    if (showBackdrop && !backdropEl) {
      backdropEl = document.createElement("div");
      if (current.overlayClassName) backdropEl.className = current.overlayClassName;
      document.body.appendChild(backdropEl);
      const mountedBackdrop = mountSlot(
        instance,
        "backdrop",
        {},
        backdropEl,
        mergeAttributes(
          current.overlayClassName ? { className: current.overlayClassName } : undefined,
          current.overlayAttributes,
        ),
      );
      backdropCleanup = mountedBackdrop.destroy;
    } else if (!showBackdrop && backdropEl) {
      backdropCleanup?.();
      backdropCleanup = null;
      backdropEl.remove();
      backdropEl = null;
    }
    if (showContent && !contentEl) {
      contentEl = document.createElement("div");
      if (current.className) contentEl.className = current.className;
      document.body.appendChild(contentEl);
      const mountedContent = mountSlot(
        instance,
        "content",
        {
          initialFocus: current.initialFocus,
          finalFocus: current.finalFocus,
          keepMounted: current.keepMounted,
        },
        contentEl,
        mergeAttributes(
          current.className ? { className: current.className } : undefined,
          current.contentAttributes,
        ),
      );
      contentCleanup = mountedContent.destroy;
    } else if (!showContent && contentEl) {
      contentCleanup?.();
      contentCleanup = null;
      contentEl.remove();
      contentEl = null;
    }
  };
  const unsubscribe = instance.subscribe(syncPresence);
  syncPresence();
  return {
    instance,
    get content() {
      return contentEl ? [contentEl] : [];
    },
    get backdrop() {
      return backdropEl ? [backdropEl] : [];
    },
    setOpen(open: boolean) {
      current = { ...current, open };
      instance.setOptions({
        id: instance.id,
        open,
        modal: current.modal ?? true,
        onOpenChange: (next: boolean, details: unknown) => {
          current.onOpenChange?.(next, details);
        },
        onOpenChangeComplete: current.onOpenChangeComplete,
      });
    },
    update(next) {
      current = { ...current, ...next };
      instance.setOptions({
        id: instance.id,
        open: current.open,
        modal: current.modal ?? true,
        onOpenChange: (open: boolean, details: unknown) => {
          current.onOpenChange?.(open, details);
        },
        onOpenChangeComplete: current.onOpenChangeComplete,
      });
      syncPresence();
    },
    destroy() {
      unsubscribe();
      backdropCleanup?.();
      contentCleanup?.();
      backdropEl?.remove();
      contentEl?.remove();
      instance.destroy();
    },
  };
}
