import { afterEach, describe, expect, it, vi } from "vitest";
import { ObservationProbe } from "./probe-observe";

class FakePerformanceObserver {
  static supportedEntryTypes = ["layout-shift", "long-animation-frame"];
  static instances: FakePerformanceObserver[] = [];
  private readonly callback: (list: PerformanceObserverEntryList) => void;

  constructor(callback: (list: PerformanceObserverEntryList) => void) {
    this.callback = callback;
    FakePerformanceObserver.instances.push(this);
  }

  observe(): void {}
  disconnect(): void {}

  emit(entries: unknown[]): void {
    this.callback({
      getEntries: () => entries,
    } as PerformanceObserverEntryList);
  }
}

afterEach(() => {
  document.body.replaceChildren();
  FakePerformanceObserver.instances = [];
  vi.unstubAllGlobals();
});

describe("ObservationProbe", () => {
  it("counts product layout reads, skips self reads and restores patches", () => {
    const originalRect = Element.prototype.getBoundingClientRect;
    const probe = new ObservationProbe();
    probe.begin();
    const element = document.createElement("div");
    document.body.append(element);
    element.getBoundingClientRect();
    probe.withSelfReads(() => element.getBoundingClientRect());
    element.getBoundingClientRect();
    const summary = probe.finish();

    expect(summary.layoutReads.count).toBe(2);
    expect(summary.layoutReads.kinds.getBoundingClientRect).toBe(2);
    expect(summary.layoutReads.stacks.some((line) => line.startsWith("getBoundingClientRect:"))).toBe(
      true,
    );
    expect(Element.prototype.getBoundingClientRect).toBe(originalRect);
  });

  it("collapses class mutations and flushes pending records on finish", () => {
    const probe = new ObservationProbe();
    probe.begin();
    const element = document.createElement("div");
    element.className = "idle";
    document.body.append(element);
    element.classList.remove("idle");
    element.classList.add("is-active");
    const summary = probe.finish();

    expect(summary.mutations.total).toBeGreaterThan(0);
    const classDeltas = summary.mutations.entries
      .filter((row) => row.attribute === "class")
      .map((row) => row.delta);
    expect(classDeltas).toContain("-idle");
    expect(classDeltas).toContain("+is-active");
  });

  it("resolves each batched attribute write against the following value", () => {
    const probe = new ObservationProbe();
    probe.begin();
    const element = document.createElement("div");
    document.body.append(element);
    element.setAttribute("data-state", "a");
    element.setAttribute("data-state", "b");
    const summary = probe.finish();

    const deltas = summary.mutations.entries
      .filter((row) => row.attribute === "data-state")
      .map((row) => row.delta);
    expect(deltas).toContain("-> a");
    expect(deltas).toContain("a -> b");
  });

  it("ingests layout shifts and long animation frames in milliseconds", () => {
    vi.stubGlobal(
      "PerformanceObserver",
      FakePerformanceObserver as unknown as typeof PerformanceObserver,
    );
    const probe = new ObservationProbe();
    probe.begin();
    const start = performance.now();
    const shift = {
      startTime: start,
      value: 0.05,
      hadRecentInput: true,
      sources: [
        {
          node: document.createElement("div"),
          previousRect: { x: 1, y: 2, width: 3, height: 4 },
          currentRect: { x: 5, y: 2, width: 3, height: 4 },
        },
      ],
    };
    const frame = {
      startTime: start,
      duration: 120,
      blockingDuration: 40,
      styleAndLayoutStart: start + 90,
      scripts: [
        {
          duration: 50,
          forcedStyleAndLayoutDuration: 20,
          sourceFunctionName: "activate",
          invoker: "click",
          sourceURL: "/app.js",
        },
      ],
    };
    for (const observer of FakePerformanceObserver.instances) {
      if (observer === FakePerformanceObserver.instances[0]) observer.emit([shift, shift]);
      else observer.emit([frame]);
    }
    const summary = probe.finish();

    expect(summary.layoutShifts.count).toBe(1);
    expect(summary.layoutShifts.totalValue).toBe(0.05);
    expect(summary.layoutShifts.entries[0]?.hadRecentInput).toBe(true);
    expect(summary.layoutShifts.entries[0]?.sources[0]?.node).toBe("div");
    expect(summary.longAnimationFrames.count).toBe(1);
    expect(summary.longAnimationFrames.maxDurationMs).toBe(120);
    expect(summary.longAnimationFrames.styleAndLayoutMs).toBe(30);
    expect(summary.longAnimationFrames.scripts[0]).toMatchObject({
      name: "activate",
      invoker: "click",
      durationMs: 50,
      forcedStyleAndLayoutMs: 20,
      count: 1,
    });
  });
});
