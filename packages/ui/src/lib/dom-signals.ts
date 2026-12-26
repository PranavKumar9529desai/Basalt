/**
 * DOM bindings layered on the single pure signal core in `@workspace/utils`
 * (ADR-0151). Every binding subscribes synchronously, writes only on change,
 * and cleans up through the caller's `DisposableStore`.
 */
import {
  effect,
  type Cleanup,
  type ReadonlySignal,
} from "@workspace/utils/pure";
import type { DisposableStore } from "@workspace/utils/pure";

export type SignalSource<T> = ReadonlySignal<T> | (() => T);
export type BindTextValue = string | number | boolean | null | undefined;
export type BindAttrValue = string | number | boolean | null | undefined;

const STRING_BOOLEAN_ATTRIBUTES: readonly string[] = Object.freeze([
  "spellcheck",
  "autocorrect",
  "autocapitalize",
  "draggable",
  "contenteditable",
  "translate",
]);

function readSource<T>(source: SignalSource<T>): T {
  return typeof source === "function" ? source() : source.get();
}

function register(cleanup: Cleanup, disposables?: DisposableStore): Cleanup {
  disposables?.add(cleanup);
  return cleanup;
}

function bindValue<T>(
  source: SignalSource<T>,
  apply: (value: T) => void,
  disposables?: DisposableStore,
): Cleanup {
  const handle = effect(() => {
    apply(readSource(source));
  });
  return register(() => handle.dispose(), disposables);
}

function applyAttribute(
  element: Element,
  name: string,
  value: BindAttrValue,
): void {
  if (value === null || value === undefined) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
    return;
  }
  if (typeof value === "boolean") {
    if (
      name.startsWith("aria-") ||
      name.startsWith("data-") ||
      STRING_BOOLEAN_ATTRIBUTES.includes(name)
    ) {
      const next = String(value);
      if (element.getAttribute(name) !== next) element.setAttribute(name, next);
      return;
    }
    if (!value) {
      if (element.hasAttribute(name)) element.removeAttribute(name);
      return;
    }
    if (element.getAttribute(name) !== "") element.setAttribute(name, "");
    return;
  }
  const next = String(value);
  if (element.getAttribute(name) !== next) element.setAttribute(name, next);
}

/** Binds `element.textContent` to a signal or accessor. */
export function bindText(
  element: Element,
  source: SignalSource<BindTextValue>,
  disposables?: DisposableStore,
): Cleanup {
  let last: string | null = null;
  return bindValue(
    source,
    (value) => {
      const next = value === null || value === undefined ? "" : String(value);
      if (next === last) return;
      last = next;
      element.textContent = next;
    },
    disposables,
  );
}

/** Binds one HTML attribute (boolean, ARIA and data semantics included). */
export function bindAttr(
  element: Element,
  name: string,
  source: SignalSource<BindAttrValue>,
  disposables?: DisposableStore,
): Cleanup {
  return bindValue(
    source,
    (value) => applyAttribute(element, name, value),
    disposables,
  );
}

/**
 * Toggles one or more whitespace-separated class tokens while preserving every
 * class the binding does not own.
 */
export function bindClass(
  element: Element,
  className: string,
  source: SignalSource<boolean>,
  disposables?: DisposableStore,
): Cleanup {
  const tokens = className.split(/\s+/).filter(Boolean);
  return bindValue(
    source,
    (value) => {
      const visible = Boolean(value);
      for (const token of tokens) element.classList.toggle(token, visible);
    },
    disposables,
  );
}

/** Toggles the native `hidden` state of an element. */
export function bindShow(
  element: HTMLElement,
  source: SignalSource<boolean>,
  disposables?: DisposableStore,
): Cleanup {
  return bindValue(
    source,
    (value) => {
      const hidden = !value;
      if (element.hidden !== hidden) element.hidden = hidden;
    },
    disposables,
  );
}

/** Binds the native `disabled` property of a form control element. */
export function bindDisabled(
  element: HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  source: SignalSource<boolean>,
  disposables?: DisposableStore,
): Cleanup {
  return bindValue(
    source,
    (value) => {
      const next = Boolean(value);
      if (element.disabled !== next) element.disabled = next;
    },
    disposables,
  );
}

/** Binds an input/textarea/select element's `value` without disrupting identical values. */
export function bindInputValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  source: SignalSource<string>,
  disposables?: DisposableStore,
): Cleanup {
  return bindValue(
    source,
    (value) => {
      if (element.value !== value) element.value = value;
    },
    disposables,
  );
}

/** Binds one inline CSS style property (supports custom properties). */
export function bindStyle(
  element: HTMLElement,
  property: string,
  source: SignalSource<string | null | undefined>,
  disposables?: DisposableStore,
): Cleanup {
  return bindValue(
    source,
    (value) => {
      if (value === null || value === undefined || value === "") {
        element.style.removeProperty(property);
      } else if (element.style.getPropertyValue(property) !== value) {
        element.style.setProperty(property, value);
      }
    },
    disposables,
  );
}

export interface KeyedListOptions<T> {
  key: (item: T, index: number) => string | number;
  create: (item: T, index: number) => Node;
  update?: (node: Node, item: T, index: number) => void;
  destroy?: (node: Node, item: T) => void;
  /** Store that owns the binding's cleanup. */
  disposables?: DisposableStore;
}

interface KeyedEntry<T> {
  node: Node;
  item: T;
}

/**
 * Reconciles a list of items into stable DOM nodes keyed by `options.key`.
 * Existing keys reuse their node and call `update`; new keys call `create`;
 * removed keys call `destroy` and leave the container. Disposal destroys and
 * removes all managed nodes.
 */
export function bindKeyedList<T>(
  container: Element,
  items: SignalSource<readonly T[]>,
  options: KeyedListOptions<T>,
): Cleanup {
  const entries = new Map<string | number, KeyedEntry<T>>();
  let disposed = false;
  const destroyAll = () => {
    for (const entry of entries.values()) {
      try {
        options.destroy?.(entry.node, entry.item);
      } finally {
        entry.node.parentNode?.removeChild(entry.node);
      }
    }
    entries.clear();
  };
  const reconcile = (nextItems: readonly T[]) => {
    if (disposed) return;
    const seen = new Set<string | number>();
    const ordered: KeyedEntry<T>[] = [];
    let index = 0;
    for (const item of nextItems) {
      const key = options.key(item, index);
      if (seen.has(key)) {
        throw new Error(`Duplicate keyed list entry key: ${String(key)}`);
      }
      seen.add(key);
      let entry = entries.get(key);
      if (!entry) {
        entry = { node: options.create(item, index), item };
        entries.set(key, entry);
      } else {
        entry.item = item;
        options.update?.(entry.node, item, index);
      }
      ordered.push(entry);
      index += 1;
    }
    for (const [key, entry] of entries) {
      if (seen.has(key)) continue;
      entries.delete(key);
      try {
        options.destroy?.(entry.node, entry.item);
      } finally {
        entry.node.parentNode?.removeChild(entry.node);
      }
    }
    let cursor = container.firstChild;
    for (const entry of ordered) {
      if (entry.node === cursor) {
        cursor = cursor.nextSibling;
      } else {
        container.insertBefore(entry.node, cursor);
      }
    }
  };
  const handle = effect(() => {
    reconcile(readSource(items));
  });
  const stop: Cleanup = () => {
    if (disposed) return;
    disposed = true;
    handle.dispose();
    destroyAll();
  };
  return register(stop, options.disposables);
}
