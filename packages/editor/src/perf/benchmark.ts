import { EditorState, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { editorBenchmarkState } from "./benchmarkState";
import { type ContentProfile, generateProfileDoc } from "./fixtures";
export { editorBenchmarkState };

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = [
  "performance",
  "editor",
  "latency",
  "keystroke",
  "benchmark",
  "document",
  "viewport",
  "decoration",
  "transaction",
  "syntax",
  "highlight",
  "wikilink",
  "preview",
  "measure",
  "baseline",
  "regression",
];

function sentence(rand: () => number): string {
  const n = 8 + Math.floor(rand() * 12);
  const words: string[] = [];
  for (let i = 0; i < n; i++)
    words.push(WORDS[Math.floor(rand() * WORDS.length)]);
  const s = words.join(" ");
  return `${s.charAt(0).toUpperCase() + s.slice(1)}.`;
}

function block(rand: () => number, index: number): string {
  // Block-widget shapes are in the mix deliberately: a fixture of prose,
  // headings and `rust` fences never reaches the table/task-query/mermaid/
  // HTML-widget dispatch, so it cannot price the work this package exists to
  // do. Blank-line terminators matter — an unterminated table or HTML block
  // would swallow the blocks after it and silently skew the mix.
  const kind = index % 11;
  switch (kind) {
    case 0:
      return `## Heading ${index} — ${sentence(rand)}`;
    case 1:
      return `${sentence(rand)} ${sentence(rand)}`;
    case 2:
      return `- item ${index}a ${sentence(rand)}\n- item ${index}b [[linked note ${index}]]\n- item ${index}c`;
    case 3:
      return `> [!note] Callout ${index}\n> ${sentence(rand)}`;
    case 4:
      return `\`\`\`rust
fn example_${index}() -> u32 {
    40 + 2
}
\`\`\``;
    case 5:
      return `#tag${index} ==highlighted== and **bold** and *italic* text ${sentence(rand)}`;
    case 6:
      return `| Note | Status | Due |
| --- | --- | --- |
| row ${index}a | open | 2026-01-0${1 + (index % 9)} |
| row ${index}b | done | 2026-02-0${1 + (index % 9)} |`;
    case 7:
      return `\`\`\`tasks
not done
sort by due
\`\`\``;
    case 8:
      return `\`\`\`mermaid
graph TD
  A${index}-->B${index}
\`\`\``;
    case 9:
      return `<div class="note-${index}">
<p>${sentence(rand)}</p>
</div>`;
    default:
      return `Energy of note ${index}: $E_{${index}} = mc^2$ and **bold**.`;
  }
}

/** Deterministic synthetic markdown of approximately `targetBytes` bytes. */
export function generateMarkdownDoc(
  targetBytes: number,
  seed = 0x9e3779b9,
): string {
  const rand = mulberry32(seed);
  const parts: string[] = [
    "---\ntitle: Benchmark Note\ntype: note\ntags:\n  - bench\n---\n\n# Benchmark Note\n\n",
  ];
  let bytes = parts[0].length;
  let i = 0;
  while (bytes < targetBytes) {
    const b = block(rand, i);
    parts.push(b);
    bytes += b.length + 2;
    i++;
  }
  // Blank line between blocks: a GFM table cannot interrupt a paragraph and a
  // CommonMark HTML block runs to the next blank line, so a single "\n" join
  // silently drops every table and lets each <div> swallow the blocks after it.
  return parts.join("\n\n");
}

export interface TypingBenchmarkSample {
  /** Target document size in bytes. */
  sizeBytes: number;
  /** Time to install the document (full-doc dispatch), ms. */
  setDocMs: number;
  samples: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

export interface TypingBenchmarkOptions {
  /** Document sizes in bytes. Default: 1KB, 10KB, 100KB. */
  sizes?: number[];
  /** Measured keystrokes per size. Default 100. */
  keystrokes?: number;
  /** Untimed keystrokes per size before measuring. Default 10. */
  warmup?: number;
  seed?: number;
  /**
   * Extension-isolation mode: temporarily swap the view to a fresh state
   * with exactly these extensions (original state restored afterwards).
   * Omit to benchmark the live state as-is.
   */
  extensions?: Extension[];
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

/**
 * Put `pos` on screen and return it.
 *
 * CodeMirror only materializes DOM for the viewport, so a keystroke at an
 * off-screen position dispatches without touching a rendered node: no
 * decoration pass, no live-preview widget, no style write. Measuring there
 * prices an UNRENDERED document — and prices the largest documents cheapest,
 * because the further the anchor sits past the fold the less of the pipeline
 * runs. Every loop below types 40% into the doc, which is off screen for
 * anything past a few KB, so this is not optional.
 *
 * `scrollIntoView` on the selection spec is the CM-sanctioned path, but the
 * scroll lands in the measure phase, so scrollTop is set directly too, and
 * the viewport is re-read afterwards: a stale read here would silently
 * restore the off-screen measurement this helper exists to prevent.
 */
function scrollAnchorIntoView(view: EditorView, pos: number): number {
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  const target = view.lineBlockAt(pos).top;
  if (Math.abs(view.scrollDOM.scrollTop - target) > 1) {
    view.scrollDOM.scrollTop = target;
  }
  const vp = view.viewport;
  if (pos < vp.from || pos > vp.to) {
    // Landing a line outside the viewport is normal (the anchor sits on the
    // boundary line); a whole document away means the scroll did not take.
    const slack =
      view.state.doc.lineAt(vp.from).length +
      view.state.doc.lineAt(vp.to).length;
    if (pos < vp.from - slack || pos > vp.to + slack) {
      throw new Error(
        `benchmark anchor ${pos} is outside the viewport [${vp.from}, ${vp.to}] — the measurement would price unrendered text`,
      );
    }
  }
  return pos;
}

/**
 * Run the typing benchmark against the live view — measures the real
 * per-keystroke cost of the full extension stack (live preview, wikilinks,
 * suggestions) across document sizes.
 *
 * Synchronous: dispatches block the UI for the duration, so default sizes
 * stay ≤ 100KB. While it runs, `editorBenchmarkState.active` is set so the
 * app's update listener skips dirty/autosave/stats handling — benchmark
 * docs are never saved into user files — and the original document is
 * restored synchronously at the end.
 */
export function runTypingBenchmark(
  view: EditorView,
  opts: TypingBenchmarkOptions = {},
): TypingBenchmarkSample[] {
  const sizes = opts.sizes ?? [1024, 10 * 1024, 100 * 1024];
  const keystrokes = opts.keystrokes ?? 100;
  const warmup = opts.warmup ?? 10;
  const seed = opts.seed ?? 0x9e3779b9;

  const originalState = view.state;
  const original = originalState.doc.toString();
  const originalAnchor = originalState.selection.main.anchor;
  const results: TypingBenchmarkSample[] = [];

  editorBenchmarkState.active = true;
  try {
    if (opts.extensions) {
      view.setState(
        EditorState.create({ doc: original, extensions: opts.extensions }),
      );
    }

    for (const size of sizes) {
      const doc = generateMarkdownDoc(size, seed);

      const t0 = performance.now();
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
      });
      const setDocMs = performance.now() - t0;

      // Type at a fixed anchor 40% into the document, scrolled into the
      // viewport so the keystrokes hit RENDERED lines — without the scroll
      // this prices an unrendered document (see scrollAnchorIntoView).
      //
      // The transaction is `{changes}` ONLY, and that is load-bearing, not
      // incidental. CM6's applyDefaultInsert builds
      // `{changes, selection: mainSel && …}` with mainSel undefined for a
      // plain keystroke — the selection is MAPPED through the change, never
      // set. live-preview.ts gates its lazy path on `!tr.selection`, so
      // adding one here flips a >4KB document out of `lazy-map` and into a
      // full document walk, then bills that walk to the keystroke. Verified
      // against the field's own path log: changes-only → lazy-map, changes
      // + selection → full-rebuild. A real typist pays the walk later, on the
      // idle tick, not here.
      let pos = scrollAnchorIntoView(
        view,
        Math.floor(view.state.doc.length * 0.4),
      );

      // pos advances so each character lands where the mapped cursor now is,
      // rather than re-inserting at one fixed offset forever.
      const type = () => {
        view.dispatch({ changes: { from: pos, insert: "x" } });
        pos += 1;
      };

      for (let i = 0; i < warmup; i++) type();

      const samples: number[] = [];
      for (let i = 0; i < keystrokes; i++) {
        const start = performance.now();
        type();
        samples.push(performance.now() - start);
      }
      samples.sort((a, b) => a - b);

      const mean =
        samples.reduce((acc, v) => acc + v, 0) / Math.max(1, samples.length);

      results.push({
        sizeBytes: size,
        setDocMs,
        samples: samples.length,
        meanMs: mean,
        p50Ms: percentile(samples, 0.5),
        p95Ms: percentile(samples, 0.95),
        maxMs: samples[samples.length - 1],
      });
    }
  } finally {
    if (opts.extensions) {
      view.setState(originalState);
    } else {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: original },
        selection: { anchor: Math.min(originalAnchor, original.length) },
      });
    }
    editorBenchmarkState.active = false;
  }

  return results;
}

/** One extension subset to measure, e.g. `{ name: "+live-preview", … }`. */
export interface IsolationVariant {
  name: string;
  extensions: Extension[];
}

export interface IsolationBenchmarkSample extends Partial<TypingBenchmarkSample> {
  variant: string;
  /** Set when this variant's run threw — timing fields are absent. */
  error?: string;
}

/**
 * Run the typing benchmark once per extension variant and tag each result
 * with the variant name. The live state is restored after every variant
 * (and again at the end). Compare variants against `base` / `full` to name
 * the per-keystroke culprit instead of guessing.
 *
 * One variant throwing (e.g. an extension that cannot survive
 * `view.setState` on the live app view) must never kill the whole run: the
 * failure is recorded as an error row and the remaining variants still
 * measure.
 */
export function runIsolationBenchmark(
  view: EditorView,
  variants: IsolationVariant[],
  opts: TypingBenchmarkOptions = {},
): IsolationBenchmarkSample[] {
  const originalState = view.state;
  const results: IsolationBenchmarkSample[] = [];
  for (const variant of variants) {
    try {
      for (const r of runTypingBenchmark(view, {
        ...opts,
        extensions: variant.extensions,
      })) {
        results.push({ ...r, variant: variant.name });
      }
    } catch (err) {
      results.push({
        variant: variant.name,
        error:
          err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      });
      try {
        view.setState(originalState);
      } catch {
        // View may be unusable; later variants surface their own errors.
      }
    }
  }
  try {
    view.setState(originalState); // no-op safety net
  } catch {
    // Best-effort final restoration.
  }
  return results;
}

// ---------------------------------------------------------------------------
// Delete benchmark — measures per-delete-backspace dispatch cost
// ---------------------------------------------------------------------------

export interface DeleteBenchmarkSample {
  /** Target document size in bytes. */
  sizeBytes: number;
  samples: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /**
   * Queue overrun: total wall time minus sum of per-dispatch samples.
   * Positive means the event queue backed up — dispatches took longer
   * than wall time because each blocked the next. This is the metric
   * that detects hold-backspace lag: OS key-repeat fires at ~33ms
   * intervals; if overrunMs > 0, deletes are piling up behind the
   * main thread and keyup (release) waits in the queue.
   */
  overrunMs: number;
}

export interface DeleteBenchmarkOptions {
  /** Document sizes in bytes. Default: 1KB, 10KB, 100KB. */
  sizes?: number[];
  /** Measured deletes per size. Default 100. */
  keystrokes?: number;
  /** Untimed deletes before measuring. Default 10. */
  warmup?: number;
  seed?: number;
  /** Optional realistic content profile (defaults to `generateMarkdownDoc`). */
  profile?: ContentProfile;
  /**
   * Extension-isolation mode: swap the view to a fresh state with exactly
   * these extensions (original restored afterwards).
   */
  extensions?: Extension[];
}

/**
 * Delete (backspace) benchmark — measures the per-character delete cost
 * with the app update listener ACTIVE (unlike the insert benchmark which
 * silences it via `editorBenchmarkState.active`).
 *
 * Why this matters: the insert benchmark silences the app's per-keystroke
 * handler (markTabDirty, setSaveStatus, stats debounce, lifecycle events)
 * so those costs are invisible. The delete benchmark measures the FULL
 * pipeline cost including app overhead — the cost the user actually feels
 * when holding backspace.
 *
 * The `overrunMs` metric captures queue backlog: if per-delete dispatches
 * take 8ms each but the OS fires key-repeat at 33ms intervals, there's no
 * backlog (overrunMs ≈ 0). If they take 40ms each, the backlog grows by
 * 7ms per repeat and keyup (release) waits behind queued deletes — the
 * "keeps deleting after release" symptom.
 *
 * Synchronous: dispatches block the UI. Restores original doc + state after.
 */
export function runDeleteBenchmark(
  view: EditorView,
  opts: DeleteBenchmarkOptions = {},
): DeleteBenchmarkSample[] {
  const sizes = opts.sizes ?? [1024, 10 * 1024, 100 * 1024];
  const keystrokes = opts.keystrokes ?? 100;
  const warmup = opts.warmup ?? 10;
  const seed = opts.seed ?? 0x9e3779b9;

  const originalState = view.state;
  const original = originalState.doc.toString();
  const originalAnchor = originalState.selection.main.anchor;
  const results: DeleteBenchmarkSample[] = [];

  // Intentionally do NOT set editorBenchmarkState.active = true.
  // The whole point is to measure real per-keystroke cost with the app's
  // update listener running (dirty marking, save scheduling, stats, lifecycle
  // events). The insert benchmark silences these for pure CM6 measurement;
  // this benchmark measures what the user actually feels.

  try {
    if (opts.extensions) {
      view.setState(
        EditorState.create({ doc: original, extensions: opts.extensions }),
      );
    }

    for (const size of sizes) {
      const doc = opts.profile
        ? generateProfileDoc(opts.profile, size, seed)
        : generateMarkdownDoc(size, seed);
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
      });

      // Position the cursor 40% in — enough text before AND after — and
      // scroll it into the viewport. Deleting off-screen measures an
      // unrendered document (see scrollAnchorIntoView).
      const deleteFrom = scrollAnchorIntoView(
        view,
        Math.floor(view.state.doc.length * 0.4),
      );
      const deleteTo = deleteFrom + 1;

      // Warmup: delete chars at a fixed position. Each delete removes the
      // char at [deleteFrom, deleteTo) and the cursor shifts left, but we
      // always delete from the same absolute position in the shrinking doc.
      for (let i = 0; i < warmup; i++) {
        if (deleteTo > view.state.doc.length) break;
        view.dispatch({ changes: { from: deleteFrom, to: deleteTo } });
      }

      const samples: number[] = [];
      const wallStart = performance.now();
      for (let i = 0; i < keystrokes; i++) {
        if (deleteTo > view.state.doc.length) break;
        const start = performance.now();
        view.dispatch({ changes: { from: deleteFrom, to: deleteTo } });
        samples.push(performance.now() - start);
      }
      const wallTime = performance.now() - wallStart;
      samples.sort((a, b) => a - b);

      const sumSamples = samples.reduce((acc, v) => acc + v, 0);
      const overrunMs = wallTime - sumSamples;

      const mean =
        samples.reduce((acc, v) => acc + v, 0) / Math.max(1, samples.length);

      results.push({
        sizeBytes: size,
        samples: samples.length,
        meanMs: mean,
        p50Ms: percentile(samples, 0.5),
        p95Ms: percentile(samples, 0.95),
        maxMs: samples[samples.length - 1],
        overrunMs,
      });
    }
  } finally {
    if (opts.extensions) {
      view.setState(originalState);
    } else {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: original },
        selection: { anchor: Math.min(originalAnchor, original.length) },
      });
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Delete-hold benchmark — async: delete, yield one frame, repeat
// ---------------------------------------------------------------------------

/** One frame of the browser paint cadence — lets rAF, idle callbacks, and
 * paint run between deletes, unlike the sync delete loop which starves them
 * by construction. Idle-scheduled work (PreviewScheduler rebuildPreview),
 * autocomplete delays, and cursor/scroll paint all participate. */
function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export interface DeleteHoldBenchmarkSample {
  /** Target document size in bytes. */
  sizeBytes: number;
  samples: number;
  /** Sync dispatch cost stats (the CodeMirror transaction itself). */
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /**
   * Full-cycle cost stats: dispatch + one yielded frame. The gap between
   * cycle-p95 and dispatch-p95 is the async work the sync delete loop
   * excludes (idle rebuilds, suggestions, paint). cycle-p95 >> dispatch-p95
   * reproduces the hold-backspace symptom in-loop.
   */
  cycleMeanMs: number;
  cycleP50Ms: number;
  cycleP95Ms: number;
  cycleMaxMs: number;
  /** Idle preview rebuilds suppressed by the hold fence in this tier. */
  suppressedRebuilds: number;
}

export interface DeleteHoldBenchmarkOptions {
  /** Document sizes in bytes. Default: 1KB, 10KB, 100KB. */
  sizes?: number[];
  /** Measured deletes per size. Default 60 (async cycles are slower). */
  keystrokes?: number;
  /** Untimed sync deletes before measuring. Default 5. */
  warmup?: number;
  seed?: number;
  /**
   * Extension-isolation mode: swap the view to a fresh state with exactly
   * these extensions (original restored afterwards).
   */
  extensions?: Extension[];
}

/**
 * Delete-hold benchmark — simulates holding backspace: one single-char
 * delete, then yield a frame so idle callbacks, rAF, and paint interleave.
 * App update listener stays ACTIVE (same as the sync delete bench).
 * Async: the UI stays responsive through the run but it takes ~seconds.
 * Restores original doc + state after.
 */
export async function runDeleteHoldBenchmark(
  view: EditorView,
  opts: DeleteHoldBenchmarkOptions = {},
): Promise<DeleteHoldBenchmarkSample[]> {
  const sizes = opts.sizes ?? [1024, 10 * 1024, 100 * 1024];
  const keystrokes = opts.keystrokes ?? 60;
  const warmup = opts.warmup ?? 5;
  const seed = opts.seed ?? 0x9e3779b9;

  const originalState = view.state;
  const original = originalState.doc.toString();
  const originalAnchor = originalState.selection.main.anchor;
  const results: DeleteHoldBenchmarkSample[] = [];

  const prevHold = editorBenchmarkState.holdActive;
  editorBenchmarkState.holdActive = true;
  try {
    if (opts.extensions) {
      view.setState(
        EditorState.create({ doc: original, extensions: opts.extensions }),
      );
    }

    for (const size of sizes) {
      editorBenchmarkState.suppressedRebuilds = 0;
      const doc = generateMarkdownDoc(size, seed);
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: doc },
      });

      // Scrolled into the viewport: the frame yield below measures the
      // paint/idle cost of RENDERED lines (see scrollAnchorIntoView).
      const deleteFrom = scrollAnchorIntoView(
        view,
        Math.floor(view.state.doc.length * 0.4),
      );
      const deleteTo = deleteFrom + 1;

      for (let i = 0; i < warmup; i++) {
        if (deleteTo > view.state.doc.length) break;
        view.dispatch({ changes: { from: deleteFrom, to: deleteTo } });
      }
      await nextFrame();

      const dispatches: number[] = [];
      const cycles: number[] = [];
      for (let i = 0; i < keystrokes; i++) {
        if (deleteTo > view.state.doc.length) break;
        const t0 = performance.now();
        view.dispatch({ changes: { from: deleteFrom, to: deleteTo } });
        dispatches.push(performance.now() - t0);
        await nextFrame();
        cycles.push(performance.now() - t0);
      }
      dispatches.sort((a, b) => a - b);
      cycles.sort((a, b) => a - b);

      const mean = (a: number[]) =>
        a.reduce((acc, v) => acc + v, 0) / Math.max(1, a.length);

      results.push({
        sizeBytes: size,
        samples: cycles.length,
        meanMs: mean(dispatches),
        p50Ms: percentile(dispatches, 0.5),
        p95Ms: percentile(dispatches, 0.95),
        maxMs: dispatches[dispatches.length - 1],
        cycleMeanMs: mean(cycles),
        cycleP50Ms: percentile(cycles, 0.5),
        cycleP95Ms: percentile(cycles, 0.95),
        cycleMaxMs: cycles[cycles.length - 1],
        suppressedRebuilds: editorBenchmarkState.suppressedRebuilds,
      });
    }
  } finally {
    editorBenchmarkState.holdActive = prevHold;
    if (opts.extensions) {
      view.setState(originalState);
    } else {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: original },
        selection: { anchor: Math.min(originalAnchor, original.length) },
      });
    }
  }

  return results;
}

export interface DeleteHoldIsolationSample extends Partial<DeleteHoldBenchmarkSample> {
  variant: string;
  /** Set when this variant's run threw — timing fields are absent. */
  error?: string;
}

/**
 * Hold-path extension isolation — one async hold run per extension subset.
 * Compare each variant's cycle-p95 against `full` to name the group whose
 * idle/paint work dominates a held delete. Failures record as error rows.
 */
export async function runDeleteHoldIsolationBenchmark(
  view: EditorView,
  variants: IsolationVariant[],
  opts: DeleteHoldBenchmarkOptions = {},
): Promise<DeleteHoldIsolationSample[]> {
  const originalState = view.state;
  const results: DeleteHoldIsolationSample[] = [];
  for (const variant of variants) {
    try {
      for (const r of await runDeleteHoldBenchmark(view, {
        ...opts,
        extensions: variant.extensions,
      })) {
        results.push({ ...r, variant: variant.name });
      }
    } catch (err) {
      results.push({
        variant: variant.name,
        error:
          err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      });
      try {
        view.setState(originalState);
      } catch {
        // View may be unusable; later variants surface their own errors.
      }
    }
  }
  try {
    view.setState(originalState); // no-op safety net
  } catch {
    // Best-effort final restoration.
  }
  return results;
}

// ---------------------------------------------------------------------------
// Report formatting
// ---------------------------------------------------------------------------

export type BenchmarkReportRow = Partial<TypingBenchmarkSample> & {
  variant?: string;
  error?: string;
  /** Delete-benchmark extra: wall time minus sum of per-dispatch samples. Positive = queue backlog. */
  overrunMs?: number;
  /** Hold-benchmark extras: full-cycle (dispatch + frame) stats. */
  cycleMeanMs?: number;
  cycleP50Ms?: number;
  cycleP95Ms?: number;
  cycleMaxMs?: number;
  /** Hold fence: idle preview rebuilds suppressed in this tier. */
  suppressedRebuilds?: number;
};

/**
 * Format benchmark rows as a markdown table with run metadata — written to
 * a temp file via `write_dev_report` so prod runs need no devtools open.
 * Error rows (a variant that threw) render as a single ERROR cell.
 */
export function formatBenchmarkReport(
  title: string,
  rows: BenchmarkReportRow[],
): string {
  const hasVariants = rows.some((r) => r.variant !== undefined);
  const hasOverrun = rows.some((r) => r.overrunMs !== undefined);
  const hasCycle = rows.some((r) => r.cycleP95Ms !== undefined);
  const header = (() => {
    const h = hasVariants
      ? ["variant", "sizeKB", "mean", "p50", "p95", "max"]
      : ["sizeKB", "mean", "p50", "p95", "max"];
    if (hasCycle) h.push("cycle-p95", "suppressed");
    if (hasOverrun) h.push("overrun");
    h.push("samples");
    return "| " + h.join(" | ") + " |";
  })();
  const rule =
    "| " +
    header
      .slice(2, -2)
      .split(" | ")
      .map(() => "---")
      .join(" | ") +
    " |";
  const lines = rows.map((r) => {
    if (r.error) return `| ${r.variant ?? "?"} | **ERROR: ${r.error}** |`;
    const cells = hasVariants
      ? [
          r.variant ?? "?",
          r.sizeBytes !== undefined ? (r.sizeBytes / 1024).toFixed(0) : "?",
        ]
      : [r.sizeBytes !== undefined ? (r.sizeBytes / 1024).toFixed(0) : "?"];
    cells.push(
      r.meanMs!.toFixed(2),
      r.p50Ms!.toFixed(2),
      r.p95Ms!.toFixed(2),
      r.maxMs!.toFixed(2),
    );
    if (hasCycle) {
      cells.push(r.cycleP95Ms !== undefined ? r.cycleP95Ms!.toFixed(2) : "?");
      cells.push(
        r.suppressedRebuilds !== undefined ? String(r.suppressedRebuilds) : "?",
      );
    }
    if (hasOverrun) {
      cells.push(
        r.overrunMs !== undefined
          ? `${r.overrunMs > 0 ? "+" : ""}${r.overrunMs.toFixed(1)}`
          : "?",
      );
    }
    cells.push(String(r.samples ?? "?"));
    return "| " + cells.join(" | ") + " |";
  });
  return [
    `# ${title}`,
    "",
    `- timestamp: ${new Date().toISOString()}`,
    `- ua: ${navigator.userAgent}`,
    `- frame budget: 16.67ms (p95 column is the number to watch)`,
    "",
    header,
    rule,
    ...lines,
    "",
  ].join("\n");
}
