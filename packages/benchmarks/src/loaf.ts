/**
 * LoAF attribution — normalize Chromium Long Animation Frame entries into a
 * deterministic script/style-layout/paint breakdown and a ranked culprit list.
 *
 * The observer itself lives in openTrace; this module is pure data work so it
 * can be exercised headlessly against synthetic entries and shared by the
 * kernel, the formatter, and trace reports.
 */

export type LoafSourceKind = "long-animation-frame" | "longtask" | "none";

/** A slow frame's top script invoker. */
export interface LoafCulprit {
  /** Chrome's script invoker, e.g. "Event dispatch" or "setTimeout". */
  invoker: string;
  /** Script URL that owned the work. */
  source: string;
  functionName?: string;
  sourceLine?: number;
  columnNumber?: number;
  sourceCharPosition?: number;
  /** Script execution cost inside the frame, in ms. */
  durationMs: number;
}

/** One normalized slow frame. */
export interface LoafFrame {
  startTimeMs: number;
  durationMs: number;
  scriptMs: number;
  styleAndLayoutMs: number;
  paintMs: number;
  source: Exclude<LoafSourceKind, "none">;
  culprits: LoafCulprit[];
}

/** Aggregate attribution for a phase, tier, or whole suite. */
export interface LoafSummary {
  source: LoafSourceKind;
  frameCount: number;
  slowFrameCount: number;
  totalMs: number;
  scriptMs: number;
  styleAndLayoutMs: number;
  paintMs: number;
  maxMs: number;
  culprits: LoafCulprit[];
  topCulprit?: LoafCulprit;
}

/** A trace window exposes its normalized frames here. */
export interface LoafWindowLike {
  tier: string;
  phase: string;
  browser: { loafFrames: readonly LoafFrame[] };
}

/** Rows that can carry structured LoAF telemetry. */
export interface LoafAttachableRow {
  tier?: string;
  phase: string;
  loafSummary?: LoafSummary;
}

/** A frame beyond this duration is worth attributing (ADR-045 follow-up). */
export const SLOW_FRAME_MS = 50;

const MAX_CULPRITS = 5;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function normalizeScript(value: unknown): LoafCulprit | null {
  const record = asRecord(value);
  if (!record) return null;
  const durationMs = num(record.duration);
  if (durationMs === null || durationMs <= 0) return null;
  const source = str(record.sourceURL) ?? str(record.source) ?? "unknown";
  const functionName =
    str(record.sourceFunctionName) ?? str(record.functionName);
  const sourceLine = num(record.sourceLine);
  const columnNumber = num(record.columnNumber);
  const sourceCharPosition = num(record.sourceCharPosition);
  return {
    invoker: str(record.invoker) ?? "script",
    source,
    durationMs,
    ...(functionName ? { functionName } : {}),
    ...(sourceLine !== null ? { sourceLine } : {}),
    ...(columnNumber !== null ? { columnNumber } : {}),
    ...(sourceCharPosition !== null ? { sourceCharPosition } : {}),
  };
}

function totalForcedLayout(value: unknown): number {
  if (!Array.isArray(value)) return 0;
  return value.reduce((acc, script) => {
    const record = asRecord(script);
    return acc + (record ? num(record.forcedStyleAndLayoutDuration) ?? 0 : 0);
  }, 0);
}

/** Convert a native (or synthetic) `long-animation-frame` entry. */
export function normalizeLoafEntry(value: unknown): LoafFrame | null {
  const record = asRecord(value);
  if (!record) return null;
  if (record.entryType !== undefined && record.entryType !== "long-animation-frame") {
    return null;
  }
  const durationMs = num(record.duration);
  if (durationMs === null || durationMs <= 0) return null;
  const startTimeMs = num(record.startTime) ?? 0;
  const scripts = Array.isArray(record.scripts) ? record.scripts : [];
  const culprits = scripts
    .map(normalizeScript)
    .filter((c): c is LoafCulprit => c !== null)
    .sort((a, b) => b.durationMs - a.durationMs);
  const renderStart = num(record.renderStart) ?? 0;
  const styleAndLayoutStart = num(record.styleAndLayoutStart) ?? 0;
  const forcedLayoutMs = totalForcedLayout(scripts);

  let scriptMs: number;
  let styleAndLayoutMs: number;
  let paintMs: number;
  if (renderStart > 0) {
    scriptMs = Math.max(0, renderStart - startTimeMs);
    if (styleAndLayoutStart > 0) {
      styleAndLayoutMs = Math.max(0, styleAndLayoutStart - renderStart);
      paintMs = Math.max(
        0,
        startTimeMs + durationMs - styleAndLayoutStart,
      );
    } else {
      styleAndLayoutMs = Math.min(forcedLayoutMs, durationMs - scriptMs);
      paintMs = Math.max(0, durationMs - scriptMs - styleAndLayoutMs);
    }
  } else {
    scriptMs = culprits.reduce((acc, c) => acc + c.durationMs, 0);
    styleAndLayoutMs = Math.min(forcedLayoutMs, durationMs - scriptMs);
    paintMs = Math.max(0, durationMs - scriptMs - styleAndLayoutMs);
  }

  return {
    startTimeMs,
    durationMs,
    scriptMs,
    styleAndLayoutMs,
    paintMs,
    source: "long-animation-frame",
    culprits: culprits.slice(0, MAX_CULPRITS),
  };
}

/** Fallback when `long-animation-frame` is unavailable: a long task only
 *  exposes its duration, so the whole span is attributed to script work. */
export function normalizeLongTaskEntry(value: unknown): LoafFrame | null {
  const record = asRecord(value);
  if (!record) return null;
  const durationMs = num(record.duration);
  if (durationMs === null || durationMs <= 0) return null;
  return {
    startTimeMs: num(record.startTime) ?? 0,
    durationMs,
    scriptMs: durationMs,
    styleAndLayoutMs: 0,
    paintMs: 0,
    source: "longtask",
    culprits: [],
  };
}

function mergeCulprits(frames: readonly LoafFrame[]): LoafCulprit[] {
  const byKey = new Map<string, LoafCulprit>();
  for (const frame of frames) {
    for (const culprit of frame.culprits) {
      const key = `${culprit.invoker}|${culprit.source}|${culprit.functionName ?? ""}|${culprit.sourceLine ?? ""}`;
      const existing = byKey.get(key);
      if (existing) existing.durationMs += culprit.durationMs;
      else byKey.set(key, { ...culprit });
    }
  }
  return [...byKey.values()]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, MAX_CULPRITS);
}

/** Sum a set of normalized frames into one comparable attribution record. */
export function aggregateLoaf(frames: readonly LoafFrame[]): LoafSummary {
  const sum = (pick: (f: LoafFrame) => number): number =>
    frames.reduce((acc, frame) => acc + pick(frame), 0);
  const culprits = mergeCulprits(frames);
  const source: LoafSourceKind =
    frames.length === 0
      ? "none"
      : frames.some((f) => f.source === "long-animation-frame")
        ? "long-animation-frame"
        : "longtask";
  return {
    source,
    frameCount: frames.length,
    slowFrameCount: frames.filter((f) => f.durationMs > SLOW_FRAME_MS).length,
    totalMs: sum((f) => f.durationMs),
    scriptMs: sum((f) => f.scriptMs),
    styleAndLayoutMs: sum((f) => f.styleAndLayoutMs),
    paintMs: sum((f) => f.paintMs),
    maxMs: frames.reduce((max, f) => Math.max(max, f.durationMs), 0),
    culprits,
    ...(culprits[0] ? { topCulprit: culprits[0] } : {}),
  };
}

/** Aggregate all frames captured in a set of trace windows. */
export function summarizeLoafWindows(
  windows: readonly LoafWindowLike[],
): LoafSummary {
  return aggregateLoaf(windows.flatMap((w) => [...w.browser.loafFrames]));
}

/** Attach per-phase attribution to rows without touching their raw values. */
export function attachLoafTelemetry<R extends LoafAttachableRow>(
  rows: readonly R[],
  windows: readonly LoafWindowLike[],
): R[] {
  const byKey = new Map<string, LoafFrame[]>();
  for (const window of windows) {
    const key = `${window.tier}::${window.phase}`;
    const existing = byKey.get(key);
    if (existing) existing.push(...window.browser.loafFrames);
    else byKey.set(key, [...window.browser.loafFrames]);
  }
  return rows.map((row) => {
    const frames = byKey.get(`${row.tier ?? ""}::${row.phase}`);
    return frames && frames.length > 0
      ? { ...row, loafSummary: aggregateLoaf(frames) }
      : row;
  });
}

/** One-line attribution used by both markdown reports. */
export function formatLoafSummary(summary: LoafSummary | undefined): string {
  if (!summary || summary.source === "none") return "n/a";
  const decomposition = `script ${summary.scriptMs.toFixed(1)}ms / layout ${summary.styleAndLayoutMs.toFixed(1)}ms / paint ${summary.paintMs.toFixed(1)}ms`;
  const culprit = summary.topCulprit
    ? ` · ${summary.topCulprit.invoker} @ ${summary.topCulprit.source}${
        summary.topCulprit.sourceLine !== undefined
          ? `:${summary.topCulprit.sourceLine}`
          : summary.topCulprit.sourceCharPosition !== undefined
            ? `@${summary.topCulprit.sourceCharPosition}`
            : ""
      }`
    : "";
  return `${decomposition}${culprit}`;
}
