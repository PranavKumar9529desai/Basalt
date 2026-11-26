import { EditorState, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { editorBenchmarkState } from "./benchmarkState";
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

/* Report formatting */

export type BenchmarkReportRow = Partial<TypingBenchmarkSample> & {
  variant?: string;
  error?: string;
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
  const header = hasVariants
    ? "| variant | sizeKB | mean | p50 | p95 | max | samples |"
    : "| sizeKB | mean | p50 | p95 | max | samples |";
  const rule = hasVariants
    ? "| --- | --- | --- | --- | --- | --- | --- |"
    : "| --- | --- | --- | --- | --- | --- |";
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
      String(r.samples ?? "?"),
    );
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
