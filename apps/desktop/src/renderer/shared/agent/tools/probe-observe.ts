/**
 * Generic observation evidence for any probe window: layout reads, DOM
 * mutations, layout shifts and long animation frames. None of it knows what
 * surface or action is being measured; a probe arms it, runs the action and
 * reads back raw facts.
 */
import type {
  LayoutShiftSummary,
  LongFrameSummary,
  MutationEntrySummary,
  ObservationSummary,
} from "./probe-types";
import {
  classDelta,
  describeNode,
  findDescriptor,
  nodeNames,
  rectText,
  round,
  truncate,
  type RawLongFrameEntry,
  type RawShiftEntry,
  type ShiftSource,
} from "./probe-observe-format";

const MAX_LAYOUT_STACKS = 80;
const MAX_MUTATION_ENTRIES = 30;
const MAX_LAYOUT_SHIFTS = 20;

interface StackSample {
  index: number;
  text: string;
}

export class ObservationProbe {
  private selfDepth = 0;
  private readCount = 0;
  private readKinds = new Map<string, number>();
  private stackSamples: StackSample[] = [];
  private restoreLayout: Array<() => void> = [];
  private mutationObserver: MutationObserver | null = null;
  private mutationTotal = 0;
  private mutationEntries = new Map<string, MutationEntrySummary>();
  private mutationTruncated = false;
  private startedAt = 0;
  private shiftCount = 0;
  private shiftValue = 0;
  private shifts: LayoutShiftSummary["entries"] = [];
  private shiftsTruncated = false;
  private seenShifts = new WeakSet<object>();
  private longFrameCount = 0;
  private longFrameMax = 0;
  private longFrameBlocking = 0;
  private longFrameStyleLayout = 0;
  private longFrameScripts = new Map<
    string,
    { name: string; invoker: string; url: string; durationMs: number; forcedMs: number; count: number }
  >();
  private scriptsTruncated = false;
  private seenLongFrames = new WeakSet<object>();
  private performanceObservers: PerformanceObserver[] = [];
  private performanceObserverTypes = new Set<string>();

  /** Run a probe-owned read without counting it as product layout work. */
  withSelfReads<T>(fn: () => T): T {
    this.selfDepth += 1;
    try {
      return fn();
    } finally {
      this.selfDepth -= 1;
    }
  }

  layoutReadCount(): number {
    return this.readCount;
  }

  layoutReadStacks(fromIndex = 0): string[] {
    return this.stackSamples
      .filter((sample) => sample.index > fromIndex)
      .map((sample) => sample.text);
  }

  private recordRead(kind: string): void {
    if (this.selfDepth > 0) return;
    this.readCount += 1;
    this.readKinds.set(kind, (this.readKinds.get(kind) ?? 0) + 1);
    if (this.stackSamples.length >= MAX_LAYOUT_STACKS) return;
    const stack = new Error().stack?.split("\n").slice(2, 5).join(" | ") ?? "";
    this.stackSamples.push({
      index: this.readCount,
      text: `${kind}: ${stack}`,
    });
  }

  private wrapGetter(
    target: object,
    property: string,
    kind: string,
  ): void {
    const own = Object.getOwnPropertyDescriptor(target, property);
    const descriptor = own ?? findDescriptor(Object.getPrototypeOf(target), property);
    if (!descriptor?.get || descriptor.configurable === false) return;
    const original = descriptor.get;
    const record = (readKind: string) => this.recordRead(readKind);
    try {
      Object.defineProperty(target, property, {
        ...descriptor,
        get(this: unknown) {
          record(kind);
          return original.call(this);
        },
      });
      this.restoreLayout.push(() => {
        if (own) Object.defineProperty(target, property, own);
        else Reflect.deleteProperty(target, property);
      });
    } catch {
      // A non-configurable host getter is left alone; the rest still count.
    }
  }

  private installLayoutReads(): void {
    const record = (kind: string) => this.recordRead(kind);
    const originalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function patchedRect(
      this: Element,
    ): DOMRect {
      record("getBoundingClientRect");
      return originalRect.call(this);
    };
    this.restoreLayout.push(() => {
      Element.prototype.getBoundingClientRect = originalRect;
    });

    const originalRects = Element.prototype.getClientRects;
    Element.prototype.getClientRects = function patchedRects(
      this: Element,
    ): DOMRectList {
      record("getClientRects");
      return originalRects.call(this);
    };
    this.restoreLayout.push(() => {
      Element.prototype.getClientRects = originalRects;
    });

    const originalStyle = window.getComputedStyle;
    window.getComputedStyle = function patchedStyle(
      element: Element,
      pseudoElement?: string | null,
    ): CSSStyleDeclaration {
      record("getComputedStyle");
      return originalStyle.call(window, element, pseudoElement);
    };
    this.restoreLayout.push(() => {
      window.getComputedStyle = originalStyle;
    });

    const geoms: Array<[object, string]> = [
      [HTMLElement.prototype, "offsetWidth"],
      [HTMLElement.prototype, "offsetHeight"],
      [HTMLElement.prototype, "offsetTop"],
      [HTMLElement.prototype, "offsetLeft"],
      [HTMLElement.prototype, "offsetParent"],
      [Element.prototype, "clientWidth"],
      [Element.prototype, "clientHeight"],
      [Element.prototype, "clientTop"],
      [Element.prototype, "clientLeft"],
      [Element.prototype, "scrollWidth"],
      [Element.prototype, "scrollHeight"],
      [Element.prototype, "scrollTop"],
      [Element.prototype, "scrollLeft"],
    ];
    for (const [target, property] of geoms) {
      this.wrapGetter(target, property, property);
    }
  }

  private nextAttributeValues(
    records: MutationRecord[],
  ): Map<MutationRecord, string | null> {
    const resolved = new Map<MutationRecord, string | null>();
    const pending = new WeakMap<Node, Map<string, string | null>>();
    for (let index = records.length - 1; index >= 0; index -= 1) {
      const record = records[index]!;
      if (record.type !== "attributes" || !record.attributeName) continue;
      const attribute = record.attributeName;
      let byAttribute = pending.get(record.target);
      if (!byAttribute) {
        byAttribute = new Map();
        pending.set(record.target, byAttribute);
      }
      let next: string | null;
      if (byAttribute.has(attribute)) {
        next = byAttribute.get(attribute) ?? null;
      } else {
        next =
          record.target instanceof Element
            ? record.target.getAttribute(attribute)
            : null;
      }
      resolved.set(record, next);
      byAttribute.set(attribute, record.oldValue);
    }
    return resolved;
  }

  private ingestMutations(records: MutationRecord[]): void {
    const nextValues = this.nextAttributeValues(records);
    for (const record of records) {
      this.mutationTotal += 1;
      const target = describeNode(record.target);
      let kind: MutationEntrySummary["kind"] = "child-list";
      let attribute: string | undefined;
      let delta = "";
      if (record.type === "attributes") {
        kind = "attribute";
        attribute = record.attributeName ?? "";
        const next = nextValues.get(record) ?? null;
        if (attribute === "class") {
          delta = classDelta(record.oldValue, next);
        } else {
          delta = truncate(
            `${truncate(record.oldValue ?? "")} -> ${truncate(next ?? "")}`,
            64,
          );
        }
      } else {
        const added = record.addedNodes.length > 0 ? `+${nodeNames(record.addedNodes)}` : "";
        const removed =
          record.removedNodes.length > 0 ? `-${nodeNames(record.removedNodes)}` : "";
        delta = truncate([added, removed].filter(Boolean).join(" "));
      }
      const key = `${target}|${kind}|${attribute ?? ""}|${delta}`;
      const existing = this.mutationEntries.get(key);
      if (existing) {
        existing.count += 1;
      } else if (this.mutationEntries.size < MAX_MUTATION_ENTRIES) {
        this.mutationEntries.set(key, { target, kind, attribute, delta, count: 1 });
      } else {
        this.mutationTruncated = true;
      }
    }
  }

  private installMutations(): void {
    if (typeof MutationObserver === "undefined" || !document.body) return;
    this.mutationObserver = new MutationObserver((records) => {
      this.ingestMutations(records);
    });
    this.mutationObserver.observe(document.body, {
      attributes: true,
      attributeOldValue: true,
      childList: true,
      subtree: true,
    });
  }

  private ingestLayoutShift(raw: unknown): void {
    const entry = raw as RawShiftEntry;
    if (typeof raw === "object" && raw !== null) {
      if (this.seenShifts.has(raw)) return;
      this.seenShifts.add(raw);
    }
    this.shiftCount += 1;
    this.shiftValue += entry.value ?? 0;
    if (this.shifts.length >= MAX_LAYOUT_SHIFTS) {
      this.shiftsTruncated = true;
      return;
    }
    const allSources = entry.sources ?? [];
    if (allSources.length > 4) this.shiftsTruncated = true;
    const sources: ShiftSource[] = allSources.slice(0, 4).map((source) => ({
      node: describeNode(source.node),
      from: rectText(source.previousRect),
      to: rectText(source.currentRect),
    }));
    this.shifts.push({
      startMs: round(entry.startTime ?? 0),
      value: Math.round((entry.value ?? 0) * 1000) / 1000,
      hadRecentInput: entry.hadRecentInput === true,
      sources,
    });
  }

  private ingestLongFrame(raw: unknown): void {
    const entry = raw as RawLongFrameEntry;
    if (typeof raw === "object" && raw !== null) {
      if (this.seenLongFrames.has(raw)) return;
      this.seenLongFrames.add(raw);
    }
    this.longFrameCount += 1;
    const duration = entry.duration ?? 0;
    this.longFrameMax = Math.max(this.longFrameMax, duration);
    this.longFrameBlocking += entry.blockingDuration ?? 0;
    if (entry.styleAndLayoutStart && entry.styleAndLayoutStart > 0) {
      this.longFrameStyleLayout += Math.max(
        0,
        (entry.startTime ?? 0) + duration - entry.styleAndLayoutStart,
      );
    }
    for (const script of entry.scripts ?? []) {
      const name = script.sourceFunctionName || "(anonymous)";
      const invoker = script.invoker || script.invokerType || "";
      const url = script.sourceURL || "";
      const key = `${name}|${invoker}|${url}`;
      const row = this.longFrameScripts.get(key) ?? {
        name,
        invoker,
        url: truncate(url, 80),
        durationMs: 0,
        forcedMs: 0,
        count: 0,
      };
      row.durationMs += script.duration ?? 0;
      row.forcedMs += script.forcedStyleAndLayoutDuration ?? 0;
      row.count += 1;
      this.longFrameScripts.set(key, row);
    }
  }

  private installPerformanceObserver(type: string, ingest: (entry: unknown) => void): void {
    if (typeof PerformanceObserver === "undefined") return;
    const supported =
      typeof PerformanceObserver.supportedEntryTypes === "undefined" ||
      PerformanceObserver.supportedEntryTypes.includes(type);
    if (!supported) return;
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) ingest(entry);
      });
      observer.observe({ type, buffered: false });
      this.performanceObservers.push(observer);
      this.performanceObserverTypes.add(type);
    } catch {
      // Entry type unsupported in this Chromium build; leave the field empty.
    }
  }

  private flushPerformanceEntries(): void {
    const read = (type: string): unknown[] => {
      try {
        return performance.getEntriesByType(type);
      } catch {
        return [];
      }
    };
    if (this.performanceObserverTypes.has("layout-shift")) {
      for (const entry of read("layout-shift")) {
        const start = (entry as RawShiftEntry).startTime ?? 0;
        if (start >= this.startedAt) this.ingestLayoutShift(entry);
      }
    }
    if (this.performanceObserverTypes.has("long-animation-frame")) {
      for (const entry of read("long-animation-frame")) {
        const start = (entry as RawLongFrameEntry).startTime ?? 0;
        if (start >= this.startedAt) this.ingestLongFrame(entry);
      }
    }
  }

  begin(): void {
    this.selfDepth = 0;
    this.readCount = 0;
    this.readKinds = new Map();
    this.stackSamples = [];
    this.restoreLayout = [];
    this.mutationTotal = 0;
    this.mutationEntries = new Map();
    this.mutationTruncated = false;
    this.startedAt = performance.now();
    this.shiftCount = 0;
    this.shiftValue = 0;
    this.shifts = [];
    this.shiftsTruncated = false;
    this.seenShifts = new WeakSet();
    this.longFrameCount = 0;
    this.longFrameMax = 0;
    this.longFrameBlocking = 0;
    this.longFrameStyleLayout = 0;
    this.longFrameScripts = new Map();
    this.scriptsTruncated = false;
    this.seenLongFrames = new WeakSet();
    this.performanceObservers = [];
    this.performanceObserverTypes = new Set();
    this.installLayoutReads();
    this.installMutations();
    this.installPerformanceObserver("layout-shift", (entry) => {
      const start = (entry as RawShiftEntry).startTime ?? 0;
      if (start >= this.startedAt) this.ingestLayoutShift(entry);
    });
    this.installPerformanceObserver("long-animation-frame", (entry) => {
      const start = (entry as RawLongFrameEntry).startTime ?? 0;
      if (start >= this.startedAt) this.ingestLongFrame(entry);
    });
  }

  finish(): ObservationSummary {
    if (this.mutationObserver) {
      this.ingestMutations(this.mutationObserver.takeRecords());
      this.mutationObserver.disconnect();
      this.mutationObserver = null;
    }
    this.flushPerformanceEntries();
    for (const observer of this.performanceObservers) observer.disconnect();
    this.performanceObservers = [];
    for (const restore of this.restoreLayout.reverse()) restore();
    this.restoreLayout = [];
    const allScripts = [...this.longFrameScripts.values()].sort(
      (a, b) => b.durationMs - a.durationMs,
    );
    if (allScripts.length > 8) this.scriptsTruncated = true;
    const scripts = allScripts
      .slice(0, 8)
      .map((script) => ({
        name: script.name,
        invoker: script.invoker,
        url: script.url,
        durationMs: round(script.durationMs, 2),
        forcedStyleAndLayoutMs: round(script.forcedMs, 2),
        count: script.count,
      }));
    const longAnimationFrames: LongFrameSummary = {
      count: this.longFrameCount,
      maxDurationMs: round(this.longFrameMax),
      blockingMs: round(this.longFrameBlocking),
      styleAndLayoutMs: round(this.longFrameStyleLayout),
      scripts,
      truncated: this.scriptsTruncated,
    };
    return {
      layoutReads: {
        count: this.readCount,
        kinds: Object.fromEntries(
          [...this.readKinds.entries()].sort((a, b) => b[1] - a[1]),
        ),
        stacks: this.layoutReadStacks(0),
      },
      mutations: {
        total: this.mutationTotal,
        entries: [...this.mutationEntries.values()].slice(0, MAX_MUTATION_ENTRIES),
        truncated: this.mutationTruncated,
      },
      layoutShifts: {
        count: this.shiftCount,
        totalValue: Math.round(this.shiftValue * 1000) / 1000,
        entries: this.shifts,
        truncated: this.shiftsTruncated,
      },
      longAnimationFrames,
    };
  }
}
