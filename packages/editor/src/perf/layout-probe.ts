import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

import { generateMarkdownDoc } from "./benchmark";
import {
  rebuildStats,
  resetRebuildStats,
  widgetDomReuse,
} from "./rebuild-stats";
import { editorBenchmarkState } from "./benchmarkState";
import { Transaction } from "@codemirror/state";

/**
 * Layout probe — the half of keystroke cost that `runTypingBenchmark` cannot
 * see. That benchmark times `view.dispatch` synchronously, so CM's measure
 * pass, height-map invalidation and style/layout recalc (all of which run
 * after the transaction, in a frame) are outside the number.
 *
 * This probe types one character, then waits for the next animation frame
 * before stopping the clock, and counts `requestMeasure` calls in the window.
 * Content shape is a first-class dimension: block-widget density (tables,
 * task queries, mermaid, html) and DQL fences are the shapes whose cost is
 * paid in measure/layout rather than in the transaction.
 */

export type DocShape = "prose" | "mixed" | "blocks" | "dql";

export interface LayoutProbeOptions {
  sizes?: number[];
  shapes?: DocShape[];
  keystrokes?: number;
  warmup?: number;
  seed?: number;
}

export interface LayoutProbeRow {
  shape: DocShape;
  sizeBytes: number;
  samples: number;
  dispatchP50Ms: number;
  dispatchP95Ms: number;
  /** dispatch + the next frame (measure, style, layout scheduling). */
  frameP50Ms: number;
  frameP95Ms: number;
  measuresPerKeystroke: number;
  /** Whole-document decoration walks per keystroke. */
  buildsPerKeystroke: number;
  nodesPerKeystroke: number;
  docBytesPerKeystroke: number;
  sanitizePerKeystroke: number;
  /** Block-widget instances constructed per keystroke. */
  widgetsPerKeystroke: number;
  /** Widget DOM actually built per keystroke (`toDOM` calls). `widgetsPerKeystroke`
   *  minus this is the `eq()` DOM reuse that kept the work off the DOM. */
  toDomPerKeystroke: number;
  /** DOM reuse ratio over the run: `1 − toDom/widgets`. null when the shape
   *  built no widgets, so the row cannot lie with a fabricated 1.0. */
  widgetDomReuse: number | null;
  /** Identity checks per keystroke that CM resolved by reusing the DOM. */
  widgetEqHitsPerKeystroke: number;
  /** Identity checks per keystroke that forced a redraw decision. */
  widgetEqMissesPerKeystroke: number;
  /** Decoration ranges the walk emitted per keystroke (all kinds). This is the
   *  churn numerator: emitted >> changed on screen means wasted range building. */
  rangesPerKeystroke: number;
  /** Widget-bearing ranges the walk emitted per keystroke. */
  widgetRangesPerKeystroke: number;
  /** Frames that never arrived inside 250ms — non-zero means the window was
   * backgrounded and the frame column is not trustworthy. */
  frameTimeouts: number;
  setDocMs: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor(sorted.length * p)),
  );
  return sorted[idx];
}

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

const SHAPE_WORDS = [
  "measure",
  "layout",
  "widget",
  "decoration",
  "viewport",
  "height",
  "transaction",
  "frame",
  "keystroke",
  "table",
  "query",
  "block",
];

function sentence(rand: () => number): string {
  const n = 8 + Math.floor(rand() * 8);
  const words: string[] = [];
  for (let i = 0; i < n; i++) {
    words.push(SHAPE_WORDS[Math.floor(rand() * SHAPE_WORDS.length)]);
  }
  return `${words.join(" ")}.`;
}

function table(index: number): string {
  return `| Note | Status | Due |
| --- | --- | --- |
| row ${index}a | open | 2026-01-0${1 + (index % 9)} |
| row ${index}b | done | 2026-02-0${1 + (index % 9)} |`;
}

function blockFor(shape: DocShape, rand: () => number, index: number): string {
  const prose = `${sentence(rand)} ${sentence(rand)}`;
  if (shape === "prose") return prose;
  if (shape === "mixed") {
    const kinds = [
      () => `## Heading ${index}`,
      () => prose,
      () => table(index),
      () => `\`\`\`tasks\nnot done\nsort by due\n\`\`\``,
      () => `\`\`\`mermaid\ngraph TD\n  A${index}-->B${index}\n\`\`\``,
      () => `<div class="note-${index}">\n<p>${prose}</p>\n</div>`,
      () => `\`\`\`dql\nTABLE file.name FROM #bench\n\`\`\``,
    ];
    return kinds[index % kinds.length]();
  }
  if (shape === "blocks") {
    const kinds = [
      () => table(index),
      () => `\`\`\`tasks\nnot done\n\`\`\``,
      () => `\`\`\`mermaid\ngraph TD\n  A${index}-->B${index}\n\`\`\``,
      () => `<div class="note-${index}">\n<p>${prose}</p>\n</div>`,
    ];
    return kinds[index % kinds.length]();
  }
  return `\`\`\`dql\nTABLE file.name, score\nFROM #bench\nSORT score DESC\n\`\`\``;
}

/** Deterministic doc of approximately `targetBytes` for a given shape. */
export function generateShapedDoc(
  targetBytes: number,
  shape: DocShape,
  seed = 0x9e3779b9,
): string {
  const rand = mulberry32(seed);
  const parts: string[] = ["# Probe Note\n\n"];
  let bytes = parts[0].length;
  let i = 0;
  while (bytes < targetBytes) {
    const b = blockFor(shape, rand, i);
    parts.push(b);
    bytes += b.length + 2;
    i++;
  }
  return parts.join("\n\n");
}

/** `requestMeasure` calls made through this view instance. */
let measureCount = 0;
export function resetMeasureCount(): void {
  measureCount = 0;
}
export function getMeasureCount(): number {
  return measureCount;
}

/**
 * Resolve on the next animation frame, but never hang: a backgrounded or
 * occluded window has its rAF callbacks throttled to zero, which would park
 * the probe forever waiting for a frame that never arrives. The timeout keeps
 * the run finite and lets the caller record that the frame number is not
 * trustworthy (run the probe with the window foregrounded).
 */
let frameTimeouts = 0;
export function getFrameTimeouts(): number {
  return frameTimeouts;
}

const nextFrame = (): Promise<void> =>
  new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(finish);
    }
    setTimeout(() => {
      if (!done) frameTimeouts += 1;
      finish();
    }, 250);
  });

/**
 * Async: each sample spans a frame so measure/layout land inside it.
 * The live document is restored afterwards (benchmark docs are never saved).
 */
export async function runLayoutProbe(
  view: EditorView,
  opts: LayoutProbeOptions = {},
): Promise<LayoutProbeRow[]> {
  // 1 MB is the "super-large vault note" tier: AGENTS §6 requires a
  // power-user-scale fixture wherever a small one exists, and per-keystroke
  // cost must be flat in document size — this row is what proves it.
  const sizes = opts.sizes ?? [4096, 10 * 1024, 100 * 1024, 1024 * 1024];
  const shapes = opts.shapes ?? ["prose", "mixed", "blocks", "dql"];
  const keystrokes = opts.keystrokes ?? 40;
  const warmup = opts.warmup ?? 5;
  const seed = opts.seed ?? 0x9e3779b9;

  const originalState: EditorState = view.state;
  const original = originalState.doc.toString();
  const originalAnchor = originalState.selection.main.anchor;

  // Count measure requests issued by CM or by block widgets on this view.
  const originalRequestMeasure = view.requestMeasure.bind(view);
  view.requestMeasure = (...args: Parameters<EditorView["requestMeasure"]>) => {
    measureCount += 1;
    return originalRequestMeasure(...args);
  };

  const rows: LayoutProbeRow[] = [];
  try {
    for (const shape of shapes) {
      for (const size of sizes) {
        const doc = generateShapedDoc(size, shape, seed);
        const t0 = performance.now();
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: doc },
        });
        const setDocMs = performance.now() - t0;
        await nextFrame();

        // Anchor in the middle so keystroke edits hit rendered lines.
        let pos = Math.floor(view.state.doc.length * 0.4);
        const dispatchSamples: number[] = [];
        const frameSamples: number[] = [];
        const timeoutsBefore = getFrameTimeouts();
        resetMeasureCount();
        resetRebuildStats();
        const wasBenchmarking = editorBenchmarkState.active;
        editorBenchmarkState.active = true;

        for (let i = 0; i < warmup + keystrokes; i++) {
          // Warmup edits prime the parse and the height map; counting them
          // would inflate every per-keystroke metric.
          if (i === warmup) {
            resetMeasureCount();
            resetRebuildStats();
          }
          const s = performance.now();
          // Realistic typing transaction: user-event tag + cursor after the
          // edit. A bare `{changes}` dispatch is not the path the editor sees.
          view.dispatch({
            changes: { from: pos, insert: "x" },
            selection: { anchor: pos + 1 },
            annotations: Transaction.userEvent.of("input.type"),
          });
          const d = performance.now() - s;
          pos += 1;
          await nextFrame();
          if (i < warmup) continue;
          dispatchSamples.push(d);
          frameSamples.push(performance.now() - s);
        }

        editorBenchmarkState.active = wasBenchmarking;
        dispatchSamples.sort((a, b) => a - b);
        frameSamples.sort((a, b) => a - b);
        const timeoutsThisRun = getFrameTimeouts() - timeoutsBefore;
        rows.push({
          shape,
          sizeBytes: size,
          samples: dispatchSamples.length,
          dispatchP50Ms: percentile(dispatchSamples, 0.5),
          dispatchP95Ms: percentile(dispatchSamples, 0.95),
          frameP50Ms: percentile(frameSamples, 0.5),
          frameP95Ms: percentile(frameSamples, 0.95),
          measuresPerKeystroke: measureCount / Math.max(1, keystrokes),
          buildsPerKeystroke: rebuildStats.builds / Math.max(1, keystrokes),
          widgetsPerKeystroke: rebuildStats.widgets / Math.max(1, keystrokes),
          toDomPerKeystroke: rebuildStats.toDom / Math.max(1, keystrokes),
          widgetDomReuse: widgetDomReuse(),
          widgetEqHitsPerKeystroke:
            rebuildStats.eqHits / Math.max(1, keystrokes),
          widgetEqMissesPerKeystroke:
            rebuildStats.eqMisses / Math.max(1, keystrokes),
          rangesPerKeystroke: rebuildStats.ranges / Math.max(1, keystrokes),
          widgetRangesPerKeystroke:
            rebuildStats.widgetRanges / Math.max(1, keystrokes),
          nodesPerKeystroke:
            rebuildStats.nodesVisited / Math.max(1, keystrokes),
          docBytesPerKeystroke:
            rebuildStats.docBytesVisited / Math.max(1, keystrokes),
          sanitizePerKeystroke:
            rebuildStats.sanitizeCalls / Math.max(1, keystrokes),
          frameTimeouts: timeoutsThisRun,
          setDocMs,
        });
      }
    }
  } finally {
    view.requestMeasure = originalRequestMeasure;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: original },
      selection: { anchor: Math.min(originalAnchor, original.length) },
    });
  }

  return rows;
}

export function formatLayoutReport(
  title: string,
  rows: LayoutProbeRow[],
): string {
  const head =
    "| shape | sizeKB | dispatch p50 | dispatch p95 | frame p50 | frame p95 | measures/keystroke | builds/keystroke | widgets/keystroke | toDom/keystroke | DOM reuse | eq hits/keystroke | eq misses/keystroke | ranges/keystroke | widget ranges/keystroke | nodes/keystroke | bytes/keystroke | sanitize/keystroke | frame timeouts |";
  const sep =
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const body = rows
    .map(
      (r) =>
        `| ${r.shape} | ${(r.sizeBytes / 1024).toFixed(1)} | ${r.dispatchP50Ms.toFixed(2)} | ${r.dispatchP95Ms.toFixed(2)} | ${r.frameP50Ms.toFixed(2)} | ${r.frameP95Ms.toFixed(2)} | ${r.measuresPerKeystroke.toFixed(2)} | ${r.buildsPerKeystroke.toFixed(2)} | ${r.widgetsPerKeystroke.toFixed(2)} | ${r.toDomPerKeystroke.toFixed(2)} | ${r.widgetDomReuse == null ? "n/a" : r.widgetDomReuse.toFixed(3)} | ${r.widgetEqHitsPerKeystroke.toFixed(2)} | ${r.widgetEqMissesPerKeystroke.toFixed(2)} | ${r.rangesPerKeystroke.toFixed(1)} | ${r.widgetRangesPerKeystroke.toFixed(2)} | ${r.nodesPerKeystroke.toFixed(1)} | ${r.docBytesPerKeystroke.toFixed(0)} | ${r.sanitizePerKeystroke.toFixed(2)} | ${r.frameTimeouts} |`,
    )
    .join("\n");
  return `# ${title}\n\n- timestamp: ${new Date().toISOString()}\n- frame budget: 16.67ms\n- "frame" spans dispatch + the next rAF, so CM measure/layout land inside it\n\n${head}\n${sep}\n${body}\n`;
}

export { generateMarkdownDoc };
