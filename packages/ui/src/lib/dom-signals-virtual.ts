/**
 * Virtualized list DOM binding layered on `@workspace/utils/pure` signals and
 * `@tanstack/virtual-core` (ADR-0151). Kept separate from `dom-signals.ts` so
 * eager boot modules that only need text/attr/class/show/keyed bindings keep
 * `@tanstack/*` chunks out of their static closure.
 */
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
  type VirtualItem,
} from "@tanstack/virtual-core";
import { effect, type DisposableStore } from "@workspace/utils/pure";
import type { SignalSource } from "./dom-signals";

function readSource<T>(source: SignalSource<T>): T {
  return typeof source === "function" ? source() : source.get();
}

export interface VirtualListOptions {
  scrollEl: HTMLElement;
  innerEl: HTMLElement;
  count: SignalSource<number>;
  estimateSize: (index: number) => number;
  overscan?: number;
  initialRect?: { width: number; height: number };
  getItemKey?: (index: number) => string | number;
  createRow: (item: VirtualItem) => HTMLElement;
  updateRow?: (el: HTMLElement, item: VirtualItem) => void;
  destroyRow?: (el: HTMLElement, key: string | number) => void;
  onVisibleItems?: (items: readonly VirtualItem[]) => void;
  disposables?: DisposableStore;
}

export interface VirtualListHandle {
  readonly virtualizer: Virtualizer<HTMLElement, Element>;
  scrollToIndex(
    index: number,
    options?: { align?: "auto" | "start" | "center" | "end" },
  ): void;
  measure(): void;
  refresh(): void;
  dispose(): void;
}

/**
 * Binds a `@tanstack/virtual-core` virtualizer to a scrollable container and
 * keyed row elements, reconciling only the visible window when signals or
 * scroll offset change.
 */
export function bindVirtualList(options: VirtualListOptions): VirtualListHandle {
  const {
    scrollEl,
    innerEl,
    count,
    estimateSize,
    overscan = 6,
    initialRect,
    getItemKey,
    createRow,
    updateRow,
    destroyRow,
    onVisibleItems,
    disposables,
  } = options;

  const mounted = new Map<string | number, HTMLElement>();
  let disposed = false;

  if (!innerEl.style.position) {
    innerEl.style.position = "relative";
  }

  let reconcile = (): void => {};
  const virtualizer = new Virtualizer<HTMLElement, Element>({
    count: readSource(count),
    getScrollElement: () => scrollEl,
    estimateSize,
    overscan,
    initialRect,
    getItemKey,
    observeElementRect: (instance, cb) =>
      observeElementRect(instance, (rect) => {
        if (rect.width === 0 && rect.height === 0) return;
        cb(rect);
      }),
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => {
      reconcile();
    },
  });

  reconcile = () => {
    if (disposed) return;
    const totalSize = virtualizer.getTotalSize();
    innerEl.style.height = `${totalSize}px`;
    const items = virtualizer.getVirtualItems();
    const seen = new Set<string | number>();

    for (const item of items) {
      const key = item.key as string | number;
      seen.add(key);
      let el = mounted.get(key);
      if (!el) {
        el = createRow(item);
        el.style.position = "absolute";
        el.style.top = "0px";
        el.style.left = "0px";
        el.style.width = "100%";
        mounted.set(key, el);
        innerEl.appendChild(el);
      } else {
        updateRow?.(el, item);
      }
      el.style.transform = `translateY(${item.start}px)`;
      el.style.height = `${item.size}px`;
    }

    for (const [key, el] of mounted) {
      if (seen.has(key)) continue;
      mounted.delete(key);
      try {
        destroyRow?.(el, key);
      } finally {
        el.remove();
      }
    }

    onVisibleItems?.(items);
  };

  const cleanupMount = virtualizer._didMount();
  virtualizer._willUpdate();

  const countHandle = effect(() => {
    const nextCount = readSource(count);
    virtualizer.setOptions({
      ...virtualizer.options,
      count: nextCount,
    });
    virtualizer._willUpdate();
    virtualizer.measure();
    reconcile();
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    countHandle.dispose();
    cleanupMount();
    for (const [key, el] of mounted) {
      try {
        destroyRow?.(el, key);
      } finally {
        el.remove();
      }
    }
    mounted.clear();
  };

  disposables?.add(dispose);

  return {
    virtualizer,
    scrollToIndex(index, opts) {
      virtualizer.scrollToIndex(index, opts);
    },
    measure() {
      virtualizer.measure();
      reconcile();
    },
    refresh() {
      reconcile();
    },
    dispose,
  };
}
