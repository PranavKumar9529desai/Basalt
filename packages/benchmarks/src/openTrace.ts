/**
 * openTrace — deep module for end-to-end open-path benchmark telemetry.
 *
 * Attributes every millisecond and byte across:
 *   Rust/NAPI -> Electron IPC -> Browser JS decode -> Framework mount -> Layout/Paint -> OS resources
 *
 * Callers use a minimal window/span interface (`beginWindow`, `span`,
 * `spanAsync`, `mark`, `endWindow`, `snapshotOsMetrics`, `formatReport`).
 * Host seams (Rust span ring buffer, platform `invoke()` timing, Electron
 * `get_process_metrics`) are injected via `configureAdapters()`.
 */
import {
  aggregateLoaf,
  formatLoafSummary,
  normalizeLoafEntry,
  normalizeLongTaskEntry,
  type LoafFrame,
  type LoafSummary,
} from "./loaf";
import { formatRenderWindow, renderMeasure } from "./renderMeasure";

export type PayloadFormat = "text" | "json" | "binary" | "cached-binary";

export interface RustIpcSpan {
  cmd: string;
  payloadFormat: PayloadFormat;
  payloadBytes: number;
  lockWaitUs: number;
  diskIoUs: number;
  parseUs: number;
  serializeUs: number;
  rustTotalUs: number;
}

export interface BrowserIpcTiming {
  cmd: string;
  dispatchMs: number;
  roundTripMs: number;
}

export interface CorrelatedIpcSpan extends BrowserIpcTiming {
  rust?: RustIpcSpan;
  ipcBridgeOverheadMs?: number;
}

export interface ProcessMetricSample {
  type: string;
  pid: number;
  rssKb: number;
  privateKb?: number;
  cpuPercent: number;
}

export interface ProcessMetricSnapshot {
  label: string;
  samples: ProcessMetricSample[];
}

export interface TraceSpanEntry {
  label: string;
  startMs: number;
  durationMs: number;
}

export interface TraceMarkEntry {
  label: string;
  tMs: number;
}

export interface TraceWindowOptions {
  tier: string;
  phase: string;
  rep: number;
  domRoot?: Element | null;
}

export interface TraceWindowResult {
  tier: string;
  phase: string;
  rep: number;
  totalMs: number;
  spans: TraceSpanEntry[];
  marks: TraceMarkEntry[];
  ipc: CorrelatedIpcSpan[];
  browser: {
    heapDeltaBytes: number | null;
    domNodeDelta: number | null;
    starveToIdleMs: number | null;
    longTaskCount: number;
    longTaskMaxMs: number;
    reactCommitSummary: string | null;
    /** Script/style-layout/paint attribution for this window's slow frames. */
    loaf: LoafSummary;
    loafFrames: LoafFrame[];
  };
  extras?: Record<string, number | string>;
}

export interface BenchTraceAdapters {
  enableRustTrace?: (enabled: boolean) => Promise<void>;
  drainRustSpans?: () => Promise<RustIpcSpan[]>;
  sampleProcessMetrics?: () => Promise<ProcessMetricSample[]>;
  setIpcTimingListener?: (
    listener: ((timing: BrowserIpcTiming) => void) | null,
  ) => void;
}

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

interface ActiveWindow {
  tier: string;
  phase: string;
  rep: number;
  domRoot: Element | null;
  startMs: number;
  spans: TraceSpanEntry[];
  marks: TraceMarkEntry[];
  ipcTimings: BrowserIpcTiming[];
  heapStart: number | null;
  domStart: number | null;
  longTaskCount: number;
  longTaskMaxMs: number;
  observer: PerformanceObserver | null;
  loafObserver: PerformanceObserver | null;
  loafFrames: LoafFrame[];
  starveToIdleMs: number | null;
  starveTimer: ReturnType<typeof setTimeout> | null;
}

function readHeapBytes(): number | null {
  if (typeof performance === "undefined") return null;
  const mem = (performance as PerformanceWithMemory).memory;
  return typeof mem?.usedJSHeapSize === "number" ? mem.usedJSHeapSize : null;
}

function countDomNodes(root: Element | null): number | null {
  if (!root || typeof root.querySelectorAll !== "function") return null;
  return root.querySelectorAll("*").length;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx] ?? 0;
}

function summarize(values: number[]): { p50: number; p95: number; max: number } {
  if (values.length === 0) return { p50: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

function fmtMs(v: number): string {
  return Number.isFinite(v) ? v.toFixed(2) : "0.00";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function readNumber(
  record: Record<string, unknown>,
  key: string,
): number | null {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export class BenchTrace {
  private adapters: BenchTraceAdapters = {};
  private enabled = false;
  private windows: TraceWindowResult[] = [];
  private osSnapshots: ProcessMetricSnapshot[] = [];
  private active: ActiveWindow | null = null;

  configureAdapters(adapters: BenchTraceAdapters): void {
    this.adapters = { ...this.adapters, ...adapters };
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  hasActiveWindow(): boolean {
    return this.active !== null;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled;
    if (enabled) {
      this.windows = [];
      this.osSnapshots = [];
    } else {
      this.adapters.setIpcTimingListener?.(null);
      this.cleanupActiveObserver();
      this.active = null;
    }
    await this.adapters.enableRustTrace?.(enabled);
  }

  beginWindow(opts: TraceWindowOptions): void {
    if (!this.enabled) return;
    this.cleanupActiveObserver();

    const startMs = performance.now();
    const ipcTimings: BrowserIpcTiming[] = [];
    const active: ActiveWindow = {
      tier: opts.tier,
      phase: opts.phase,
      rep: opts.rep,
      domRoot: opts.domRoot ?? null,
      startMs,
      spans: [],
      marks: [],
      ipcTimings,
      heapStart: readHeapBytes(),
      domStart: countDomNodes(opts.domRoot ?? null),
      longTaskCount: 0,
      longTaskMaxMs: 0,
      observer: null,
      loafObserver: null,
      loafFrames: [],
      starveToIdleMs: null,
      starveTimer: null,
    };

    if (typeof PerformanceObserver !== "undefined") {
      const onEntries = (list: PerformanceObserverEntryList) => {
        for (const entry of list.getEntries()) this.recordFrameEntry(entry);
      };
      try {
        const loaf = new PerformanceObserver(onEntries);
        loaf.observe({ entryTypes: ["long-animation-frame"] });
        active.loafObserver = loaf;
      } catch {
        // LoAF is Chromium-only; longtask below carries the fallback.
      }
      try {
        const longTasks = new PerformanceObserver(onEntries);
        longTasks.observe({ entryTypes: ["longtask"] });
        active.observer = longTasks;
      } catch {
        // longtask entryType unsupported in headless/non-browser runtimes
      }
    }

    active.starveTimer = setTimeout(() => {
      active.starveToIdleMs = performance.now() - startMs;
    }, 0);

    this.adapters.setIpcTimingListener?.((timing) => {
      ipcTimings.push(timing);
    });

    renderMeasure.begin();
    this.active = active;
  }

  /** Ingest one native or synthetic frame entry. Public so headless tests can
   *  drive attribution without installing a PerformanceObserver. Long-task
   *  entries feed the fallback only where no LoAF frame was observed. */
  recordFrameEntry(value: unknown): void {
    const active = this.active;
    if (!active) return;
    const record = asRecord(value);
    if (!record) return;
    const entryType = record.entryType;
    const looksLikeLoaf =
      entryType === "long-animation-frame" ||
      (entryType === undefined && Array.isArray(record.scripts));
    if (looksLikeLoaf) {
      const frame = normalizeLoafEntry(value);
      if (frame) active.loafFrames.push(frame);
      return;
    }
    if (entryType === "longtask" || entryType === undefined) {
      const duration = readNumber(record, "duration") ?? 0;
      active.longTaskCount += 1;
      active.longTaskMaxMs = Math.max(active.longTaskMaxMs, duration);
      if (active.loafFrames.some((f) => f.source === "long-animation-frame")) {
        return;
      }
      const frame = normalizeLongTaskEntry(value);
      if (frame) active.loafFrames.push(frame);
    }
  }

  mark(label: string): void {
    if (!this.active) return;
    this.active.marks.push({
      label,
      tMs: performance.now() - this.active.startMs,
    });
  }

  span<T>(label: string, fn: () => T): T {
    if (!this.active) return fn();
    const startMs = performance.now() - this.active.startMs;
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      this.active.spans.push({
        label,
        startMs,
        durationMs: performance.now() - t0,
      });
    }
  }

  async spanAsync<T>(label: string, fn: () => Promise<T>): Promise<T> {
    if (!this.active) return fn();
    const active = this.active;
    const startMs = performance.now() - active.startMs;
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      active.spans.push({
        label,
        startMs,
        durationMs: performance.now() - t0,
      });
    }
  }

  async endWindow(
    extras?: Record<string, number | string>,
  ): Promise<TraceWindowResult> {
    const active = this.active;
    this.cleanupActiveObserver();
    this.active = null;
    this.adapters.setIpcTimingListener?.(null);

    if (!active) {
      return {
        tier: "unknown",
        phase: "unknown",
        rep: 0,
        totalMs: 0,
        spans: [],
        marks: [],
        ipc: [],
        browser: {
          heapDeltaBytes: null,
          domNodeDelta: null,
          starveToIdleMs: null,
          longTaskCount: 0,
          longTaskMaxMs: 0,
          reactCommitSummary: null,
          loaf: aggregateLoaf([]),
          loafFrames: [],
        },
        ...(extras ? { extras } : {}),
      };
    }

    const totalMs = performance.now() - active.startMs;

    const renderWin = renderMeasure.end();
    const reactCommitSummary =
      renderWin && renderWin.samples > 0 ? formatRenderWindow(renderWin) : null;

    const heapEnd = readHeapBytes();
    const heapDeltaBytes =
      active.heapStart !== null && heapEnd !== null
        ? heapEnd - active.heapStart
        : null;

    const domEnd = countDomNodes(active.domRoot);
    const domNodeDelta =
      active.domStart !== null && domEnd !== null
        ? domEnd - active.domStart
        : null;

    const rustSpans = (await this.adapters.drainRustSpans?.()) ?? [];
    const rustByCmd = new Map<string, RustIpcSpan[]>();
    for (const r of rustSpans) {
      const queue = rustByCmd.get(r.cmd);
      if (queue) queue.push(r);
      else rustByCmd.set(r.cmd, [r]);
    }

    const ipc: CorrelatedIpcSpan[] = active.ipcTimings.map((timing) => {
      const cmdKey =
        timing.cmd === "open_note" && !rustByCmd.get("open_note")?.length
          ? "read_file"
          : timing.cmd;
      const rust = rustByCmd.get(cmdKey)?.shift();
      if (!rust) return timing;
      return {
        ...timing,
        rust,
        ipcBridgeOverheadMs: Math.max(
          0,
          timing.roundTripMs - rust.rustTotalUs / 1000,
        ),
      };
    });

    const result: TraceWindowResult = {
      tier: active.tier,
      phase: active.phase,
      rep: active.rep,
      totalMs,
      spans: active.spans,
      marks: active.marks,
      ipc,
      browser: {
        heapDeltaBytes,
        domNodeDelta,
        starveToIdleMs: active.starveToIdleMs,
        longTaskCount: active.longTaskCount,
        longTaskMaxMs: active.longTaskMaxMs,
        reactCommitSummary,
        loaf: aggregateLoaf(active.loafFrames),
        loafFrames: [...active.loafFrames],
      },
      ...(extras ? { extras } : {}),
    };

    this.windows.push(result);
    return result;
  }

  async snapshotOsMetrics(label: string): Promise<void> {
    if (!this.enabled || !this.adapters.sampleProcessMetrics) return;
    const samples = await this.adapters.sampleProcessMetrics();
    this.osSnapshots.push({ label, samples });
  }

  getWindows(): readonly TraceWindowResult[] {
    return this.windows;
  }

  getOsSnapshots(): readonly ProcessMetricSnapshot[] {
    return this.osSnapshots;
  }

  formatReport(title: string, meta?: Record<string, string>): string {
    const lines: string[] = [
      `# ${title}`,
      "",
      `- **Generated**: ${new Date().toISOString()}`,
      `- **Windows**: ${this.windows.length}`,
    ];
    if (meta) {
      for (const [k, v] of Object.entries(meta)) {
        lines.push(`- **${k}**: ${v}`);
      }
    }
    lines.push("");

    // Group by tier + phase for summary table
    const groups = new Map<string, TraceWindowResult[]>();
    for (const w of this.windows) {
      const key = `${w.tier}::${w.phase}`;
      const list = groups.get(key);
      if (list) list.push(w);
      else groups.set(key, [w]);
    }

    lines.push("## Tier Summary (p50 / p95 / max)", "");
    lines.push(
      "| Tier | Phase | Reps | Total (ms) | Rust Disk/Parse/Ser/Lock (ms) | IPC Bridge (ms) | Payload (B, fmt) | Browser Spans (p50 ms) | Starve (ms) | LongTask Max (ms) | Heap Δ (KB) | DOM Δ |",
    );
    lines.push(
      "| --- | --- | ---: | --- | --- | --- | --- | --- | --- | --- | --- | ---: |",
    );

    for (const [, rows] of groups) {
      const first = rows[0]!;
      const totals = summarize(rows.map((r) => r.totalMs));
      const rustFieldP50 = (
        pick: (r: RustIpcSpan) => number,
      ): string =>
        fmtMs(
          summarize(
            rows.map((row) =>
              row.ipc.reduce(
                (acc, c) => acc + (c.rust ? pick(c.rust) / 1000 : 0),
                0,
              ),
            ),
          ).p50,
        );
      const rustCell = `${rustFieldP50((r) => r.diskIoUs)} / ${rustFieldP50((r) => r.parseUs)} / ${rustFieldP50((r) => r.serializeUs)} / ${rustFieldP50((r) => r.lockWaitUs)}`;
      const bridge = summarize(
        rows.map((r) =>
          r.ipc.reduce((acc, c) => acc + (c.ipcBridgeOverheadMs ?? 0), 0),
        ),
      );
      const lastRust = rows
        .flatMap((r) => r.ipc)
        .map((c) => c.rust)
        .find((r): r is RustIpcSpan => r !== undefined);
      const payloadCell = lastRust
        ? `${lastRust.payloadBytes} (${lastRust.payloadFormat})`
        : "-";
      const spanLabels = [...new Set(rows.flatMap((r) => r.spans.map((s) => s.label)))];
      const browserSpanCell =
        spanLabels.length > 0
          ? spanLabels
              .map((lbl) => {
                const vals = rows.flatMap((r) =>
                  r.spans.filter((s) => s.label === lbl).map((s) => s.durationMs),
                );
                return `${lbl}:${fmtMs(summarize(vals).p50)}`;
              })
              .join(", ")
          : "-";
      const starveVals = rows
        .map((r) => r.browser.starveToIdleMs)
        .filter((v): v is number => v !== null);
      const starveCell =
        starveVals.length > 0 ? fmtMs(summarize(starveVals).p50) : "n/a";
      const ltMax = Math.max(...rows.map((r) => r.browser.longTaskMaxMs), 0);
      const heapVals = rows
        .map((r) => r.browser.heapDeltaBytes)
        .filter((v): v is number => v !== null);
      const heapCell =
        heapVals.length > 0
          ? (summarize(heapVals).p50 / 1024).toFixed(1)
          : "n/a";
      const domVals = rows
        .map((r) => r.browser.domNodeDelta)
        .filter((v): v is number => v !== null);
      const domCell =
        domVals.length > 0 ? String(Math.round(summarize(domVals).p50)) : "n/a";

      lines.push(
        `| ${first.tier} | ${first.phase} | ${rows.length} | ${fmtMs(totals.p50)} / ${fmtMs(totals.p95)} / ${fmtMs(totals.max)} | ${rustCell} | ${fmtMs(bridge.p50)} / ${fmtMs(bridge.p95)} | ${payloadCell} | ${browserSpanCell} | ${starveCell} | ${fmtMs(ltMax)} | ${heapCell} | ${domCell} |`,
      );
    }

    const loafGroups = new Map<string, LoafFrame[]>();
    for (const window of this.windows) {
      if (window.browser.loafFrames.length === 0) continue;
      const key = `${window.tier}::${window.phase}`;
      const list = loafGroups.get(key);
      if (list) list.push(...window.browser.loafFrames);
      else loafGroups.set(key, [...window.browser.loafFrames]);
    }
    if (loafGroups.size > 0) {
      lines.push("", "## Long Animation Frames (script / layout / paint)", "");
      lines.push(
        "| Tier | Phase | Slow frames | Total (ms) | Script (ms) | Style+layout (ms) | Paint (ms) |",
      );
      lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
      for (const [key, frames] of loafGroups) {
        const [tier, phase] = key.split("::");
        const summary = aggregateLoaf(frames);
        lines.push(
          `| ${tier} | ${phase} | ${summary.slowFrameCount} | ${fmtMs(summary.totalMs)} | ${fmtMs(summary.scriptMs)} | ${fmtMs(summary.styleAndLayoutMs)} | ${fmtMs(summary.paintMs)} |`,
        );
        if (summary.topCulprit) {
          lines.push(
            `| | culprit | | \`${summary.topCulprit.invoker} @ ${summary.topCulprit.source}\` | | |`,
          );
        }
      }
    }

    if (this.osSnapshots.length > 0) {
      const byTier = new Map<
        string,
        { start?: ProcessMetricSample[]; end?: ProcessMetricSample[] }
      >();
      for (const snap of this.osSnapshots) {
        if (snap.label.endsWith(":start")) {
          const tier = snap.label.slice(0, -":start".length);
          const entry = byTier.get(tier) ?? {};
          entry.start = snap.samples;
          byTier.set(tier, entry);
        } else if (snap.label.endsWith(":end")) {
          const tier = snap.label.slice(0, -":end".length);
          const entry = byTier.get(tier) ?? {};
          entry.end = snap.samples;
          byTier.set(tier, entry);
        }
      }
      const runEnd = this.osSnapshots.find((s) => s.label === "run-end")?.samples;
      const deltaRows: string[] = [];
      for (const [tier, pair] of byTier) {
        const endSamples = pair.end ?? runEnd;
        if (!pair.start || !endSamples) continue;
        const startByKey = new Map(
          pair.start.map((s) => [`${s.type}:${s.pid}`, s]),
        );
        for (const endSample of endSamples) {
          const startSample = startByKey.get(`${endSample.type}:${endSample.pid}`);
          if (!startSample) continue;
          const rssDeltaMb = ((endSample.rssKb - startSample.rssKb) / 1024).toFixed(1);
          const privDeltaMb =
            endSample.privateKb !== undefined && startSample.privateKb !== undefined
              ? ((endSample.privateKb - startSample.privateKb) / 1024).toFixed(1)
              : "n/a";
          deltaRows.push(
            `| ${tier} | ${endSample.type} | ${endSample.pid} | ${rssDeltaMb} | ${privDeltaMb} | ${endSample.cpuPercent.toFixed(1)} |`,
          );
        }
      }
      if (deltaRows.length > 0) {
        lines.push("", "## OS Resource Deltas (Per Tier)", "");
        lines.push("| Tier | Type | PID | RSS Δ (MB) | Private Δ (MB) | End CPU % |");
        lines.push("| --- | --- | ---: | ---: | ---: | ---: |");
        lines.push(...deltaRows);
      }

      lines.push("", "## OS Process Metrics", "");
      lines.push("| Checkpoint | Type | PID | RSS (MB) | Private (MB) | CPU % |");
      lines.push("| --- | --- | ---: | ---: | ---: | ---: |");
      for (const snap of this.osSnapshots) {
        for (const s of snap.samples) {
          lines.push(
            `| ${snap.label} | ${s.type} | ${s.pid} | ${(s.rssKb / 1024).toFixed(1)} | ${s.privateKb !== undefined ? (s.privateKb / 1024).toFixed(1) : "n/a"} | ${s.cpuPercent.toFixed(1)} |`,
          );
        }
      }
    }

    lines.push("", "## Raw Per-Rep Trace", "");
    lines.push(
      "| Tier | Phase | Rep | Total (ms) | Spans | React | LoAF | Extras |",
    );
    lines.push("| --- | --- | ---: | ---: | --- | --- | --- | --- |");
    for (const w of this.windows) {
      const spanStr =
        w.spans.length > 0
          ? w.spans.map((s) => `${s.label}:${fmtMs(s.durationMs)}`).join(", ")
          : "-";
      const reactStr = w.browser.reactCommitSummary ?? "-";
      const extraStr = w.extras
        ? Object.entries(w.extras)
            .map(([k, v]) => `${k}=${v}`)
            .join(", ")
        : "-";
      lines.push(
        `| ${w.tier} | ${w.phase} | ${w.rep} | ${fmtMs(w.totalMs)} | ${spanStr} | ${reactStr} | ${formatLoafSummary(w.browser.loaf)} | ${extraStr} |`,
      );
    }

    return lines.join("\n") + "\n";
  }

  private cleanupActiveObserver(): void {
    if (this.active?.observer) {
      this.active.observer.disconnect();
      this.active.observer = null;
    }
    if (this.active?.loafObserver) {
      this.active.loafObserver.disconnect();
      this.active.loafObserver = null;
    }
    if (this.active?.starveTimer !== null && this.active?.starveTimer !== undefined) {
      clearTimeout(this.active.starveTimer);
      this.active.starveTimer = null;
    }
  }
}

export const benchTrace = new BenchTrace();
