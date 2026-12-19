/**
 * Framework-free virtualizer port of the core windowing math the React
 * prompt list used (`@tanstack/virtual-core` options: dynamic measure,
 * overscan, padding, auto-alignment scroll retries). DOM ownership stays in
 * `PromptList`; this module only tracks sizes, offsets and ranges.
 */

export interface VirtualMeasurement {
  index: number;
  start: number;
  size: number;
  end: number;
  key: number;
}

export interface VirtualRange {
  startIndex: number;
  endIndex: number;
}

export interface PromptVirtualizerOptions {
  estimateSize: number;
  overscan?: number;
  paddingStart?: number;
  paddingEnd?: number;
  initialRect?: { width: number; height: number };
  onChange?: () => void;
}

function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1.01;
}

function findNearestBinarySearch(
  low: number,
  high: number,
  getValue: (index: number) => number,
  value: number,
): number {
  let lowBound = low;
  let highBound = high;
  while (lowBound <= highBound) {
    const middle = ((lowBound + highBound) / 2) | 0;
    const current = getValue(middle);
    if (current < value) lowBound = middle + 1;
    else if (current > value) highBound = middle - 1;
    else return middle;
  }
  return lowBound > 0 ? lowBound - 1 : 0;
}

function calculateRange(
  measurements: readonly VirtualMeasurement[],
  outerSize: number,
  scrollOffset: number,
): VirtualRange | null {
  if (measurements.length === 0 || outerSize <= 0) return null;
  const lastIndex = measurements.length - 1;
  const getOffset = (index: number) => measurements[index]!.start;
  let startIndex = findNearestBinarySearch(0, lastIndex, getOffset, scrollOffset);
  let endIndex = startIndex;
  while (
    endIndex < lastIndex &&
    measurements[endIndex]!.end < scrollOffset + outerSize
  ) {
    endIndex++;
  }
  return { startIndex, endIndex };
}

export class PromptVirtualizer {
  private readonly estimateSize: number;
  private readonly overscan: number;
  private readonly paddingStart: number;
  private readonly paddingEnd: number;
  private readonly initialRect: { width: number; height: number };
  private onChange: (() => void) | undefined;
  private count = 0;
  private measurements: VirtualMeasurement[] = [];
  private measurementsDirty = true;
  private rangeDirty = true;
  private readonly itemSizeCache = new Map<number, number>();
  private readonly elementsCache = new Map<number, Element>();
  private scrollElement: HTMLElement | null = null;
  private targetWindow: Window | null = null;
  private scrollRect: { width: number; height: number } | null = null;
  private scrollOffset: number | null = null;
  private isScrolling = false;
  private scrollAdjustments = 0;
  private range: VirtualRange | null = null;
  private lastNotifyKey = "";
  private rowObserver: ResizeObserver | null = null;
  private scrollObserver: ResizeObserver | null = null;
  private removeScrollListener: (() => void) | null = null;
  private scrollResetTimer: number | null = null;

  constructor(options: PromptVirtualizerOptions) {
    this.estimateSize = options.estimateSize;
    this.overscan = options.overscan ?? 1;
    this.paddingStart = options.paddingStart ?? 0;
    this.paddingEnd = options.paddingEnd ?? 0;
    this.initialRect = options.initialRect ?? { width: 0, height: 0 };
    this.onChange = options.onChange;
  }

  setOnChange(onChange: (() => void) | undefined): void {
    this.onChange = onChange;
  }

  setCount(count: number): void {
    this.count = Math.max(0, count);
    this.measurementsDirty = true;
    this.rangeDirty = true;
    this.recompute();
    this.maybeNotify();
  }

  private recompute(): void {
    if (this.measurementsDirty) {
      const measurements: VirtualMeasurement[] = [];
      let cursor = this.paddingStart;
      for (let index = 0; index < this.count; index += 1) {
        const measured = this.itemSizeCache.get(index);
        const size = typeof measured === "number" ? measured : this.estimateSize;
        measurements[index] = {
          index,
          start: cursor,
          size,
          end: cursor + size,
          key: index,
        };
        cursor += size;
      }
      this.measurements = measurements;
      this.measurementsDirty = false;
      this.rangeDirty = true;
    }
    if (this.rangeDirty) {
      this.range = calculateRange(
        this.measurements,
        this.getSize(),
        this.getScrollOffset(),
      );
      this.rangeDirty = false;
    }
  }

  private getSize(): number {
    this.scrollRect = this.scrollRect ?? this.initialRect;
    return this.scrollRect.height;
  }

  private getScrollOffset(): number {
    this.scrollOffset = this.scrollOffset ?? 0;
    return this.scrollOffset;
  }

  private getNeutralScrollOffset(): number {
    this.scrollOffset = 0;
    this.rangeDirty = true;
    return 0;
  }

  private currentKey(): string {
    const range = this.range;
    return `${this.isScrolling ? 1 : 0}:${range?.startIndex ?? "n"}:${range?.endIndex ?? "n"}`;
  }

  private notify(): void {
    this.recompute();
    this.onChange?.();
  }

  private maybeNotify(): void {
    this.recompute();
    const key = this.currentKey();
    if (key !== this.lastNotifyKey) {
      this.lastNotifyKey = key;
      this.onChange?.();
    }
  }

  getRange(): VirtualRange | null {
    this.recompute();
    return this.range;
  }

  getMeasurements(): readonly VirtualMeasurement[] {
    this.recompute();
    return this.measurements;
  }

  getTotalSize(): number {
    this.recompute();
    const last = this.measurements[this.measurements.length - 1];
    const end = last ? last.end : this.paddingStart;
    return Math.max(end + this.paddingEnd, 0);
  }

  getVirtualItems(): VirtualMeasurement[] {
    this.recompute();
    const range = this.range;
    if (!range) return [];
    const start = Math.max(range.startIndex - this.overscan, 0);
    const end = Math.min(range.endIndex + this.overscan, this.count - 1);
    const items: VirtualMeasurement[] = [];
    for (let index = start; index <= end; index += 1) {
      const item = this.measurements[index];
      if (item) items.push(item);
    }
    return items;
  }


  resetScroll(): void {
    this.scrollOffset = 0;
    this.scrollAdjustments = 0;
    this.rangeDirty = true;
    if (this.scrollElement) {
      if (this.scrollElement.scrollTop !== 0) this.scrollElement.scrollTop = 0;
      this.scrollToOffset(0);
    }
    this.recompute();
  }

  syncScrollRect(): void {
    const element = this.scrollElement;
    if (!element) return;
    const width = Math.round(element.offsetWidth);
    const height = Math.round(element.offsetHeight);
    if (width === 0 && height === 0) return;
    if (this.scrollRect?.width === width && this.scrollRect.height === height) {
      return;
    }
    this.scrollRect = { width, height };
    this.rangeDirty = true;
    this.recompute();
  }

  attach(scrollElement: HTMLElement | null): void {
    if (this.scrollElement === scrollElement) return;
    this.detach();
    if (!scrollElement) {
      this.maybeNotify();
      return;
    }
    this.scrollElement = scrollElement;
    this.targetWindow = scrollElement.ownerDocument.defaultView;
    this.scrollOffset = null;
    this.scrollRect = null;

    const updateRect = (rect: { width: number; height: number }) => {
      this.scrollRect = {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
      this.rangeDirty = true;
      this.maybeNotify();
    };

    const getRect = () => ({
      width: scrollElement.offsetWidth,
      height: scrollElement.offsetHeight,
    });

    this.elementsCache.forEach((node) => {
      this.getObserver()?.observe(node, { box: "border-box" });
    });

    updateRect(getRect());
    const win = this.targetWindow;
    const ResizeObserverCtor = this.getResizeObserverCtor();
    if (win && ResizeObserverCtor) {
      const observer = new ResizeObserverCtor(
        (entries: ResizeObserverEntry[]) => {
          const entry = entries[0];
          const box = entry?.borderBoxSize?.[0];
          if (box) {
            updateRect({ width: box.inlineSize, height: box.blockSize });
          } else {
            updateRect(getRect());
          }
        },
      );
      this.scrollObserver = observer;
      observer.observe(scrollElement, { box: "border-box" });
    }

    const onScroll = () => {
      const offset = scrollElement.scrollTop;
      this.scrollAdjustments = 0;
      this.scrollOffset = offset;
      this.rangeDirty = true;
      this.isScrolling = true;
      if (this.scrollResetTimer !== null) {
        clearTimeout(this.scrollResetTimer);
      }
      if (win) {
        this.scrollResetTimer = win.setTimeout(() => {
          this.scrollResetTimer = null;
          this.scrollOffset = scrollElement.scrollTop;
          this.isScrolling = false;
          this.rangeDirty = true;
          this.maybeNotify();
        }, 150);
      }
      this.maybeNotify();
    };
    scrollElement.addEventListener("scroll", onScroll, { passive: true });
    this.removeScrollListener = () =>
      scrollElement.removeEventListener("scroll", onScroll);

    // Initializes the observed offset and aligns the first render.
    this.scrollOffset = this.getNeutralScrollOffset();
    this.scrollToOffset(0);
    this.maybeNotify();
  }

  private getResizeObserverCtor(): typeof ResizeObserver | undefined {
    const win = this.targetWindow as
      | (Window & { ResizeObserver?: typeof ResizeObserver })
      | null;
    return win?.ResizeObserver;
  }

  private getObserver(): ResizeObserver | null {
    if (this.rowObserver) return this.rowObserver;
    const ResizeObserverCtor = this.getResizeObserverCtor();
    if (!this.targetWindow || !ResizeObserverCtor) return null;
    const observer = new ResizeObserverCtor((entries: ResizeObserverEntry[]) => {
      for (const entry of entries) {
        this.measureElement(entry.target as HTMLElement);
      }
    });
    this.rowObserver = observer;
    return observer;
  }

  private measureSize(node: HTMLElement): number {
    return Math.max(this.estimateSize, node.getBoundingClientRect().height);
  }

  measureElement(node: HTMLElement | null): void {
    if (!node) return;
    const raw = node.getAttribute("data-index");
    if (raw === null) return;
    const index = Number.parseInt(raw, 10);
    if (!Number.isFinite(index)) return;
    const item = this.measurements[index];
    if (!item) {
      this.recompute();
    }
    if (this.elementsCache.get(index) !== node) {
      const previous = this.elementsCache.get(index);
      if (previous) this.getObserver()?.unobserve(previous);
      this.elementsCache.set(index, node);
      this.getObserver()?.observe(node, { box: "border-box" });
    }
    if (!node.isConnected) return;
    const measurement = this.measurements[index];
    if (!measurement) return;
    const size = this.measureSize(node);
    const existing = this.itemSizeCache.get(measurement.key) ?? measurement.size;
    const delta = size - existing;
    if (delta === 0) return;
    if (measurement.start < this.getScrollOffset() + this.scrollAdjustments) {
      this.scrollAdjustments += delta;
      this.scrollToOffset(this.getScrollOffset(), this.scrollAdjustments);
    }
    this.itemSizeCache.set(measurement.key, size);
    this.measurementsDirty = true;
    this.rangeDirty = true;
    this.notify();
  }

  unmeasureElement(node: HTMLElement | null): void {
    if (!node) return;
    for (const [key, cached] of this.elementsCache) {
      if (cached === node) {
        this.getObserver()?.unobserve(node);
        this.elementsCache.delete(key);
      }
    }
  }

  private getMaxScrollOffset(): number {
    const element = this.scrollElement;
    if (!element) return 0;
    return element.scrollHeight - element.clientHeight;
  }

  private getOffsetForAlignment(
    toOffset: number,
    align: "start" | "end" | "center" | "auto",
    itemSize: number,
  ): number {
    if (!this.scrollElement) return 0;
    const size = this.getSize();
    const scrollOffset = this.getScrollOffset();
    let resolved = align;
    if (resolved === "auto") {
      resolved = toOffset >= scrollOffset + size ? "end" : "start";
    }
    let offset = toOffset;
    if (resolved === "center") {
      offset += (itemSize - size) / 2;
    } else if (resolved === "end") {
      offset -= size;
    }
    return Math.max(Math.min(this.getMaxScrollOffset(), offset), 0);
  }

  private getOffsetForIndex(
    index: number,
    align: "start" | "end" | "center" | "auto" = "auto",
  ): [number, "start" | "end" | "center" | "auto"] | undefined {
    const clamped = Math.max(0, Math.min(index, this.count - 1));
    const item = this.measurements[clamped];
    if (!item) {
      this.recompute();
      const again = this.measurements[clamped];
      if (!again) return undefined;
      return this.getOffsetForIndex(again.index, align);
    }
    const size = this.getSize();
    const scrollOffset = this.getScrollOffset();
    let resolved = align;
    if (resolved === "auto") {
      if (item.end >= scrollOffset + size) resolved = "end";
      else if (item.start <= scrollOffset) resolved = "start";
      else return [scrollOffset, resolved];
    }
    if (resolved === "end" && clamped === this.count - 1) {
      return [this.getMaxScrollOffset(), resolved];
    }
    const toOffset = resolved === "end" ? item.end : item.start;
    return [this.getOffsetForAlignment(toOffset, resolved, item.size), resolved];
  }

  private scrollToOffset(offset: number, adjustments = 0): void {
    const element = this.scrollElement;
    if (!element) return;
    const target = offset + adjustments;
    if (typeof element.scrollTo === "function") {
      element.scrollTo({ top: target });
    }
  }

  scrollToIndex(
    index: number,
    options: {
      align?: "start" | "end" | "center" | "auto";
      behavior?: ScrollBehavior;
    } = {},
  ): void {
    if (!this.scrollElement) return;
    const clamped = Math.max(0, Math.min(index, this.count - 1));
    let attempts = 0;
    const maxAttempts = 10;

    const tryScroll = (align: "start" | "end" | "center" | "auto") => {
      const offsetInfo = this.getOffsetForIndex(clamped, align);
      if (!offsetInfo) return;
      const [offset, resolvedAlign] = offsetInfo;
      this.scrollToOffset(offset);
      const win = this.targetWindow;
      if (!win) return;
      const scheduleRetry = () => {
        attempts += 1;
        if (attempts < maxAttempts) {
          win.requestAnimationFrame(() => tryScroll(resolvedAlign));
        }
      };
      win.requestAnimationFrame(() => {
        const currentOffset = this.getScrollOffset();
        const afterInfo = this.getOffsetForIndex(clamped, resolvedAlign);
        if (!afterInfo) return;
        if (!approxEqual(afterInfo[0], currentOffset)) scheduleRetry();
      });
    };

    tryScroll(options.align ?? "auto");
  }

  dispose(): void {
    this.detach();
    this.targetWindow = null;
  }

  private detach(): void {
    this.removeScrollListener?.();
    this.removeScrollListener = null;
    this.scrollObserver?.disconnect();
    this.scrollObserver = null;
    this.rowObserver?.disconnect();
    this.rowObserver = null;
    if (this.scrollResetTimer !== null && this.targetWindow) {
      this.targetWindow.clearTimeout(this.scrollResetTimer);
      this.scrollResetTimer = null;
    }
    this.elementsCache.clear();
    this.scrollElement = null;
    this.scrollRect = null;
    this.scrollOffset = null;
    this.scrollAdjustments = 0;
  }
}
