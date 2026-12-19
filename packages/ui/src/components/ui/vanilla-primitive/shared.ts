/**
 * Shared primitive plumbing for the vanilla UI SDK mounts: author attributes,
 * DOM part binding, id fallback and the common mount/update lifecycle.
 */
import type { Part, PrimitiveInstance } from "@ui-sdk/core";
import {
  attrs,
  ref,
  subscribe,
  takeOwnId,
} from "@ui-sdk/core/renderer";

export type VanillaAttrValue = string | number | boolean | null | undefined;
export type VanillaAttributes = Record<string, VanillaAttrValue>;
export type AnyState = Record<string, unknown>;

export interface AttributeFieldOptions {
  id?: string;
  className?: string;
  ariaLabel?: string;
  attributes?: VanillaAttributes;
}

export interface VanillaControl<Options> {
  readonly element: HTMLButtonElement | HTMLInputElement | HTMLDivElement;
  readonly instance: PrimitiveInstance;
  update(next: Partial<Options>): void;
  setAttributes(attributes: VanillaAttributes | undefined): void;
  destroy(): void;
}

export interface ControlState<Options> {
  current: Options;
}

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

export function controlId(prefix: string, explicit?: string): string {
  if (explicit) return explicit;
  nextControlId += 1;
  return `ui-sdk-vanilla-${prefix}-${nextControlId}`;
}

const STRING_BOOLEAN_ATTRIBUTES = new Set([
  "spellcheck",
  "autocorrect",
  "autocapitalize",
  "draggable",
  "contenteditable",
  "translate",
]);

function applyHtmlAttribute(
  el: HTMLElement,
  name: string,
  value: VanillaAttrValue,
): void {
  if (name === "className") {
    if (value === null || value === undefined || value === false) {
      el.removeAttribute("class");
    } else {
      el.setAttribute("class", String(value));
    }
    return;
  }
  if (value === null || value === undefined) {
    el.removeAttribute(name);
    return;
  }
  if (typeof value === "boolean") {
    if (
      name.startsWith("aria-") ||
      name.startsWith("data-") ||
      STRING_BOOLEAN_ATTRIBUTES.has(name)
    ) {
      el.setAttribute(name, String(value));
      return;
    }
    if (!value) {
      el.removeAttribute(name);
      return;
    }
    el.setAttribute(name, "");
    return;
  }
  el.setAttribute(name, String(value));
}

function applyHtmlAttributes(
  el: HTMLElement,
  attributes: VanillaAttributes | undefined,
): void {
  if (!attributes) return;
  for (const [name, value] of Object.entries(attributes)) {
    applyHtmlAttribute(el, name, value);
  }
}

export interface MountedSlot {
  part: Part;
  state: () => AnyState;
  sync: () => void;
  destroy: () => void;
}

export function mountSlot(
  instance: PrimitiveInstance,
  slot: string,
  slotProps: Record<string, unknown>,
  element: HTMLElement,
  getAttributes: () => VanillaAttributes | undefined,
  onState?: (state: AnyState) => void,
): MountedSlot {
  const part = instance.part(slot, slotProps);
  takeOwnId(part, getAttributes()?.id);
  let previousSlotAttrs = new Set<string>();
  let previousAuthorKeys = new Set<string>();
  const sync = () => {
    const state = instance.get() as AnyState;
    const authorAttributes = getAttributes();
    const nextAttrs = attrs(
      part,
      slotProps,
      state,
    ) as Record<string, VanillaAttrValue>;
    const keys = new Set([...previousSlotAttrs, ...Object.keys(nextAttrs)]);
    for (const name of keys) {
      const value = nextAttrs[name];
      if (value === undefined) {
        if (authorAttributes && name in authorAttributes) continue;
        element.removeAttribute(name);
      } else {
        if (AUTHOR_OWNED.has(name) && authorAttributes?.[name] != null) continue;
        element.setAttribute(name, String(value));
      }
    }
    for (const name of previousAuthorKeys) {
      const stillPresent =
        authorAttributes &&
        name in authorAttributes &&
        authorAttributes[name] != null;
      if (stillPresent) continue;
      const domName = name === "className" ? "class" : name;
      if (!(name in nextAttrs) || nextAttrs[name] === undefined) {
        element.removeAttribute(domName);
      }
    }
    previousSlotAttrs = new Set(Object.keys(nextAttrs));
    previousAuthorKeys = new Set(Object.keys(authorAttributes ?? {}));
    applyHtmlAttributes(element, authorAttributes);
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

export function mergeAttributes(
  base: VanillaAttributes | undefined,
  extra: VanillaAttributes | undefined,
): VanillaAttributes | undefined {
  if (!base) return extra;
  if (!extra) return base;
  return { ...base, ...extra };
}

export function resolveControlAttributes(
  options: AttributeFieldOptions,
): VanillaAttributes | undefined {
  return mergeAttributes(
    options.ariaLabel ? { "aria-label": options.ariaLabel } : undefined,
    mergeAttributes(
      options.className ? { className: options.className } : undefined,
      mergeAttributes(
        options.attributes,
        options.id ? { id: options.id } : undefined,
      ),
    ),
  );
}

/**
 * Creates the primitive and its core-bound root part, then wires the common
 * update/setAttributes/destroy surface. `state.current` holds the latest
 * options for primitive callbacks.
 */
export function createAttributedControl<
  Options extends AttributeFieldOptions,
>(
  prefix: string,
  element: HTMLButtonElement | HTMLInputElement | HTMLDivElement,
  state: ControlState<Options>,
  create: (state: ControlState<Options>, id: string) => PrimitiveInstance,
  applyOptions: (
    instance: PrimitiveInstance,
    state: ControlState<Options>,
  ) => void,
  onState?: (state: AnyState) => void,
): VanillaControl<Options> {
  const instance = create(state, controlId(prefix, state.current.id));
  const mounted = mountSlot(
    instance,
    "root",
    {},
    element,
    () => resolveControlAttributes(state.current),
    onState,
  );
  return {
    element,
    instance,
    update(next) {
      state.current = { ...state.current, ...next };
      mounted.sync();
      applyOptions(instance, state);
    },
    setAttributes(attributes) {
      state.current = { ...state.current, attributes };
      mounted.sync();
    },
    destroy() {
      mounted.destroy();
      instance.destroy();
    },
  };
}
