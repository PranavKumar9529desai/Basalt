import { basename } from "@workspace/utils/pure";
/**
 * Shared TTI marks (ADR-010 counterpart on the boot path).
 *
 * Webview-side stamps taken at fixed startup points, the Rust timing payload
 * helpers, and the long-task capture that prices main-thread blocking during
 * boot. Kept apart from the report builder so app code (routes, app-shell) can
 * stamp a mark without pulling markdown assembly into the boot graph.
 *
 * Marks use `performance.now()` — ms since navigation start — and are
 * first-write-wins. Rust marks arrive as `rust:*` µs durations relative to
 * the process start, a different origin; only `clock.ts` converts between
 * them.
 */

declare global {
  interface Window {
    /** Stamped by an inline script in index.html BEFORE any module fetch. */
    __basaltStart?: number;
  }
}

/** One main-thread task over 50 ms, with Chromium's attribution. */
export interface BootLongTask {
  startTime: number;
  duration: number;
  /** Script src > container name > container type > "self". */
  attribution: string;
}

const marks: Record<string, number> = {};
export { marks };

// `__basaltStart` is stamped by index.html's inline script, which runs AFTER
// the document response and after render-blocking CSS — it is NOT navigation
// start (`performance.now()`'s zero). Recording it under its own name is the
// fix for the old "nav → js_entry" row, which subtracted this mark from
// `js_entry` and printed 99.5 ms for a 423 ms window.
if (typeof window !== "undefined" && window.__basaltStart !== undefined) {
  marks.inline_script = window.__basaltStart;
}

export const bootLongTasks: BootLongTask[] = [];
let longTaskObserver: PerformanceObserver | null = null;
let bootWindowClosed = false;

/** `longtask` entries carry attribution in Chromium; the base lib type omits
 *  it, hence the cast. */
interface LongTaskEntryLike extends PerformanceEntry {
  attribution?: {
    containerType?: string;
    containerName?: string;
    containerSrc?: string;
  }[];
}

if (typeof PerformanceObserver !== "undefined") {
  const record = (list: PerformanceObserverEntryList) => {
    for (const entry of list.getEntries()) {
      const a = (entry as LongTaskEntryLike).attribution?.[0];
      const src = a?.containerSrc ? basename(a.containerSrc) : undefined;
      bootLongTasks.push({
        startTime: entry.startTime,
        duration: entry.duration,
        attribution:
          src ||
          a?.containerName ||
          a?.containerType ||
          entry.name ||
          "unknown",
      });
    }
  };
  try {
    // `buffered` is only valid with `type`; pairing it with `entryTypes` makes
    // the observer reject the options (Chromium warns and ignores the flag).
    longTaskObserver = new PerformanceObserver(record);
    longTaskObserver.observe({
      type: "longtask",
      buffered: true,
    });
  } catch {
    // buffered or longtask observation not supported in this runtime
    try {
      longTaskObserver = new PerformanceObserver(record);
      longTaskObserver.observe({ entryTypes: ["longtask"] });
    } catch {
      longTaskObserver = null;
      // observation not supported
    }
  }
}

export function closeBootTtiWindow(): void {
  bootWindowClosed = true;
  longTaskObserver?.disconnect();
  longTaskObserver = null;
}

export function ttiMark(name: string): void {
  if (bootWindowClosed) return;
  if (marks[name] === undefined) marks[name] = performance.now();
}

/** Force a synchronous style+layout of the committed DOM (read side-effect
 * only). rAF callbacks run pre-layout, so timing around this call materialises
 * the first frame's style+layout cost that would otherwise stay lazy until
 * paint — it splits the commit→paint window into layout vs paint. */
export function forceLayoutFlush(): void {
  void document.documentElement.offsetHeight;
}

// Aux mark: when every font used by the first paint has finished loading.
// Prompted at module scope so the clock starts at entry eval, not at report
// time; ttiMark stamps the RESOLUTION instant (first-write-wins).
if (typeof document !== "undefined" && document.fonts?.ready) {
  void document.fonts.ready.then(() => ttiMark("fonts_ready"));
}

// Rust marks ride in `BootResult.timings` as `rust:<name>` → µs. One place
// owns that shape, so the rows, the timeline and the table cannot drift.
export const RUST_PREFIX = "rust:";

export function rustKeyName(key: string): string {
  return key.startsWith(RUST_PREFIX) ? key.slice(RUST_PREFIX.length) : key;
}

/** Raw µs for a Rust phase, or undefined when the backend did not stamp it. */
export function rustUs(
  timings: Record<string, number> | undefined,
  name: string,
): number | undefined {
  return timings?.[`${RUST_PREFIX}${name}`];
}

export function usToMs(us: number): number {
  return us / 1000;
}
