/**
 * Shared primitive plumbing for the vanilla UI SDK mounts: author attributes,
 * class/style composition, DOM part binding, id fallback and the common
 * mount/update lifecycle.
 */
import type { Part, PrimitiveInstance } from "@ui-sdk/core";
import {
  attrs,
  ref,
  subscribe,
  takeOwnId,
} from "./renderer-adapter";

export type VanillaStyle =
  | string
  | Record<string, string | number | null | undefined>;
export type VanillaAttrValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | VanillaStyle;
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

export function controlId(prefix: string, explicit?: string): string {
  if (explicit) return explicit;
  const suffix =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `ui-sdk-vanilla-${prefix}-${suffix}`;
}

const STRING_BOOLEAN_ATTRIBUTES: readonly string[] = Object.freeze([
  "spellcheck",
  "autocorrect",
  "autocapitalize",
  "draggable",
  "contenteditable",
  "translate",
]);

interface StyleEntry {
  value: string;
  priority: "" | "important";
}

function stylePropertyName(property: string): string {
  const trimmed = property.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("--")) return trimmed;
  const kebab = trimmed.replace(
    /[A-Z]/g,
    (letter) => `-${letter.toLowerCase()}`,
  );
  return kebab.startsWith("ms-") ? `-${kebab}` : kebab;
}

function parseStyleString(style: string): Array<[string, StyleEntry]> {
  const entries: Array<[string, StyleEntry]> = [];
  let start = 0;
  let depth = 0;
  let quote = "";
  for (let index = 0; index <= style.length; index += 1) {
    const char = style[index];
    if (index === style.length || (char === ";" && depth === 0 && !quote)) {
      const segment = style.slice(start, index).trim();
      start = index + 1;
      if (!segment) continue;
      const colon = segment.indexOf(":");
      if (colon <= 0) continue;
      const property = segment.slice(0, colon).trim();
      let value = segment.slice(colon + 1).trim();
      let priority: "" | "important" = "";
      if (/!important\s*$/i.test(value)) {
        priority = "important";
        value = value.replace(/\s*!important\s*$/i, "").trim();
      }
      if (property && value) {
        entries.push([stylePropertyName(property), { value, priority }]);
      }
      continue;
    }
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")" && depth > 0) {
      depth -= 1;
    }
  }
  return entries;
}

function collectStyleEntries(
  style: VanillaAttrValue,
  into: Map<string, StyleEntry>,
): void {
  if (style === null || style === undefined || typeof style === "boolean") {
    return;
  }
  if (typeof style === "string") {
    for (const [property, entry] of parseStyleString(style)) {
      into.set(property, entry);
    }
    return;
  }
  for (const [rawProperty, rawValue] of Object.entries(style)) {
    if (rawValue === null || rawValue === undefined) continue;
    const property = stylePropertyName(rawProperty);
    let value = String(rawValue).trim();
    if (!property || !value) continue;
    let priority: "" | "important" = "";
    if (/!important\s*$/i.test(value)) {
      priority = "important";
      value = value.replace(/\s*!important\s*$/i, "").trim();
    }
    into.set(property, { value, priority });
  }
}

function styleToCssText(style: VanillaAttrValue | undefined): string {
  if (style === null || style === undefined || typeof style === "boolean") {
    return "";
  }
  if (typeof style === "string") return style.trim();
  const declarations: string[] = [];
  for (const [rawProperty, rawValue] of Object.entries(style)) {
    if (rawValue === null || rawValue === undefined) continue;
    const property = stylePropertyName(rawProperty);
    if (!property) continue;
    declarations.push(`${property}:${String(rawValue)}`);
  }
  return declarations.join(";");
}

function classTokensFromSource(
  source: VanillaAttributes | undefined,
  into: string[],
  seen: Set<string>,
): boolean {
  if (!source) return false;
  let present = false;
  for (const key of ["className", "class"] as const) {
    if (!(key in source)) continue;
    present = true;
    const value = source[key];
    if (typeof value !== "string" && typeof value !== "number") continue;
    for (const token of String(value).split(/\s+/)) {
      if (!token || seen.has(token)) continue;
      seen.add(token);
      into.push(token);
    }
  }
  return present;
}

function classText(source: VanillaAttributes | undefined): string | null {
  if (!source) return null;
  let present = false;
  const tokens: string[] = [];
  for (const key of ["className", "class"] as const) {
    if (!(key in source)) continue;
    present = true;
    const value = source[key];
    if (typeof value !== "string" && typeof value !== "number") continue;
    const text = String(value).trim();
    if (text) tokens.push(text);
  }
  return present ? tokens.join(" ") : null;
}

function normalizeAttributeValue(
  name: string,
  value: VanillaAttrValue,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") {
    if (
      name.startsWith("aria-") ||
      name.startsWith("data-") ||
      STRING_BOOLEAN_ATTRIBUTES.includes(name)
    ) {
      return String(value);
    }
    return value ? "" : null;
  }
  if (typeof value === "object") return null;
  return String(value);
}

export interface MountedSlot {
  part: Part;
  state: () => AnyState;
  sync: () => void;
  destroy: () => void;
}

type SlotPropsSource =
  | Record<string, unknown>
  | (() => Record<string, unknown>);

export function mountSlot(
  instance: PrimitiveInstance,
  slot: string,
  slotProps: SlotPropsSource,
  element: HTMLElement,
  getAttributes: () => VanillaAttributes | undefined,
  onState?: (state: AnyState) => void,
  getDerivedAttributes?: () => VanillaAttributes | undefined,
): MountedSlot {
  const dynamicProps = typeof slotProps === "function";
  let currentSlotProps = dynamicProps
    ? (slotProps as () => Record<string, unknown>)()
    : slotProps;
  const part = instance.part(slot, currentSlotProps);
  takeOwnId(part, getAttributes()?.id);

  const initialAttributes = new Map<string, string>();
  for (const attribute of Array.from(element.attributes)) {
    initialAttributes.set(attribute.name, attribute.value);
  }
  const initialClass = initialAttributes.get("class") ?? "";
  const initialStyles = new Map<string, StyleEntry>();
  for (let index = 0; index < element.style.length; index += 1) {
    const property = element.style.item(index);
    initialStyles.set(property, {
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property) === "important"
        ? "important"
        : "",
    });
  }

  let previousManagedAttributes = new Set<string>();
  let previousManagedStyles = new Set<string>();
  let managedClass = false;

  const restoreInitialAttribute = (name: string) => {
    const initial = initialAttributes.get(name);
    if (initial === undefined) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
    } else if (element.getAttribute(name) !== initial) {
      element.setAttribute(name, initial);
    }
  };

  const sync = () => {
    if (dynamicProps) {
      const nextProps = (slotProps as () => Record<string, unknown>)();
      if (nextProps !== currentSlotProps) {
        currentSlotProps = nextProps;
        instance.part(slot, currentSlotProps);
      }
    }
    const state = instance.get() as AnyState;
    const authorAttributes = getAttributes();
    const renderedAttributes = attrs(
      part,
      currentSlotProps,
      state,
    ) as Record<string, VanillaAttrValue>;
    const derivedAttributes = getDerivedAttributes?.();
    const primitiveAttributes = derivedAttributes
      ? { ...renderedAttributes, ...derivedAttributes }
      : renderedAttributes;

    const targetAttributes = new Map<string, string>();
    const authorKeys = new Set<string>();
    const collectAttributes = (
      source: Record<string, VanillaAttrValue> | undefined,
      isAuthor: boolean,
    ) => {
      if (!source) return;
      for (const [name, rawValue] of Object.entries(source)) {
        if (name === "className" || name === "class" || name === "style") {
          continue;
        }
        if (isAuthor) authorKeys.add(name);
        const value = normalizeAttributeValue(name, rawValue);
        if (value === null) targetAttributes.delete(name);
        else targetAttributes.set(name, value);
      }
    };
    collectAttributes(primitiveAttributes, false);
    collectAttributes(authorAttributes, true);

    for (const name of previousManagedAttributes) {
      if (!targetAttributes.has(name)) restoreInitialAttribute(name);
    }
    for (const name of authorKeys) {
      if (targetAttributes.has(name)) continue;
      if (element.hasAttribute(name)) element.removeAttribute(name);
      previousManagedAttributes.delete(name);
    }
    for (const [name, value] of targetAttributes) {
      if (element.getAttribute(name) !== value) element.setAttribute(name, value);
    }
    previousManagedAttributes = new Set(targetAttributes.keys());

    const primitiveHasClass = Boolean(
      primitiveAttributes &&
        ("className" in primitiveAttributes || "class" in primitiveAttributes),
    );
    const authorHasClass = Boolean(
      authorAttributes &&
        ("className" in authorAttributes || "class" in authorAttributes),
    );
    if (primitiveHasClass || authorHasClass || managedClass) {
      const tokens: string[] = [];
      const seen = new Set<string>();
      for (const token of initialClass.split(/\s+/)) {
        if (!token || seen.has(token)) continue;
        seen.add(token);
        tokens.push(token);
      }
      classTokensFromSource(primitiveAttributes, tokens, seen);
      classTokensFromSource(authorAttributes, tokens, seen);
      const merged = tokens.join(" ");
      if (merged) {
        if (element.getAttribute("class") !== merged) {
          element.setAttribute("class", merged);
        }
      } else if (element.hasAttribute("class")) {
        element.removeAttribute("class");
      }
      managedClass = primitiveHasClass || authorHasClass;
    }

    const primitiveHasStyle = Boolean(
      primitiveAttributes && "style" in primitiveAttributes,
    );
    const authorHasStyle = Boolean(
      authorAttributes && "style" in authorAttributes,
    );
    if (primitiveHasStyle || authorHasStyle || previousManagedStyles.size > 0) {
      const styles = new Map<string, StyleEntry>();
      if (primitiveAttributes && "style" in primitiveAttributes) {
        collectStyleEntries(primitiveAttributes.style, styles);
      }
      if (authorAttributes && "style" in authorAttributes) {
        collectStyleEntries(authorAttributes.style, styles);
      }
      for (const property of previousManagedStyles) {
        if (styles.has(property)) continue;
        const initial = initialStyles.get(property);
        if (initial) {
          element.style.setProperty(property, initial.value, initial.priority);
        } else {
          element.style.removeProperty(property);
        }
      }
      for (const [property, entry] of styles) {
        if (
          element.style.getPropertyValue(property) !== entry.value ||
          element.style.getPropertyPriority(property) !== entry.priority
        ) {
          element.style.setProperty(property, entry.value, entry.priority);
        }
      }
      previousManagedStyles = new Set(styles.keys());
    }

    onState?.(state);
  };
  sync();
  const bindElement = ref(part, { by: "core" });
  bindElement(element);
  const unsubscribe = subscribe(part, sync);
  let destroyed = false;
  return {
    part,
    state: () => instance.get() as AnyState,
    sync,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      unsubscribe();
      bindElement(null);
      for (const name of previousManagedAttributes) {
        restoreInitialAttribute(name);
      }
      previousManagedAttributes.clear();
      for (const property of previousManagedStyles) {
        const initial = initialStyles.get(property);
        if (initial) {
          element.style.setProperty(property, initial.value, initial.priority);
        } else {
          element.style.removeProperty(property);
        }
      }
      previousManagedStyles.clear();
      if (managedClass) {
        if (initialClass) element.setAttribute("class", initialClass);
        else if (element.hasAttribute("class")) element.removeAttribute("class");
        managedClass = false;
      }
    },
  };
}

export function mergeAttributes(
  base: VanillaAttributes | undefined,
  extra: VanillaAttributes | undefined,
): VanillaAttributes | undefined {
  if (!base) return extra;
  if (!extra) return base;
  const merged: VanillaAttributes = { ...base, ...extra };

  const baseClass = classText(base);
  const extraClass = classText(extra);
  if (baseClass !== null && extraClass !== null) {
    delete merged.class;
    delete merged.className;
    merged.className = [baseClass, extraClass].filter(Boolean).join(" ");
  } else if (baseClass !== null && extra.class !== undefined) {
    delete merged.className;
  }

  if (
    base.style !== undefined &&
    extra.style !== undefined &&
    extra.style !== null
  ) {
    const combined = [styleToCssText(base.style), styleToCssText(extra.style)]
      .filter(Boolean)
      .join(";");
    merged.style = combined;
  }
  return merged;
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
export interface AttributedControlHooks<Options extends AttributeFieldOptions> {
  rootSlotProps?: (state: ControlState<Options>) => Record<string, unknown>;
  derivedAttributes?: (state: ControlState<Options>) => VanillaAttributes | undefined;
}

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
  hooks?: AttributedControlHooks<Options>,
): VanillaControl<Options> {
  const instance = create(state, controlId(prefix, state.current.id));
  const mounted = mountSlot(
    instance,
    "root",
    hooks?.rootSlotProps ? () => hooks.rootSlotProps!(state) : {},
    element,
    () => resolveControlAttributes(state.current),
    onState,
    hooks?.derivedAttributes
      ? () => hooks.derivedAttributes!(state)
      : undefined,
  );
  return {
    element,
    instance,
    update(next) {
      state.current = { ...state.current, ...next };
      applyOptions(instance, state);
      mounted.sync();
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
