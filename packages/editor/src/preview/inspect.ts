/**
 * Live Preview — inspection of one decoration build (debug/agent seam).
 *
 * `livePreviewField` holds the truth about what the preview emitted; nothing
 * else can answer "is this marker concealed, is the range atomic, do two
 * replaces overlap". This module only *reports* it: no rebuild, no view
 * mutation, no second rendering path. The agent tool `preview_state` is the
 * consumer (see `scripts/agent/README.md`).
 *
 * Kinds are read from the runtime decoration fields, never from class names: a
 * bundler renames `MarkDecoration` to `_MarkDecoration` (Vite pre-bundles the
 * dependency that way), and a minified build renames it to anything. `widget`
 * is null for marks and lines, `isReplace` is set on replace decorations only.
 */
import type { EditorState } from "@codemirror/state";
import {
  EditorView,
  type Decoration,
  type DecorationSet,
} from "@codemirror/view";
import type { PreviewBuild } from "./collector/preview-state";
import { inlineDecorations, livePreviewField } from "./live-preview";
import { renderModeFacet } from "./render-mode";

/** A widget-less replace: the source is gone from the DOM. */
export interface ConcealedRow {
  line: number;
  from: number;
  to: number;
  /** Document text the range conceals, clipped for a terminal-sized report. */
  text: string;
  /** Present in `EditorView.atomicRanges` (cursor motion skips it). */
  atomic: boolean;
}

/** Two replace ranges that intersect. CodeMirror renders that as a broken line,
 *  so it is always a bug, never a valid state. */
export interface ReplaceOverlap {
  first: { from: number; to: number; what: string };
  second: { from: number; to: number; what: string };
}

export interface PreviewInspection {
  focus: { built: boolean; dom: boolean };
  renderMode: "live" | "reading" | "source";
  mode: "window" | "document";
  complete: boolean;
  window: { from: number; to: number };
  counts: {
    lines: number;
    marks: number;
    /** Replace decorations that render a widget. */
    replaces: number;
    /** Zero-width widget anchors (code flair, callout header). */
    points: number;
    /** Widget-less replaces: concealed source. */
    concealed: number;
    atomic: number;
  };
  cursor: {
    line: number;
    column: number;
    head: number;
    /** A concealment covers the cursor's line. */
    concealed: boolean;
    /** Mark classes covering the cursor's line (the reveal, if any). */
    marks: string[];
  };
  concealed: { items: ConcealedRow[]; total: number; truncated: boolean };
  /** Must be empty; non-empty means two replaces fight over one range. */
  overlaps: ReplaceOverlap[];
}

const TEXT_CLIP = 48;
const OVERLAP_CLIP = 5;

/** Fields the public typings omit but every runtime decoration carries:
 *  `widget` (null for marks/lines) and `isReplace` (replace decorations only).
 *  Read through `in`, so nothing here trusts an unchecked shape. */
function runtimeFields(deco: Decoration): {
  widget: unknown;
  isReplace: boolean;
} {
  const value: unknown = deco;
  const carrier = typeof value === "object" && value !== null ? value : {};
  const widget = "widget" in carrier ? carrier.widget : null;
  const isReplace = "isReplace" in carrier && carrier.isReplace === true;
  return { widget, isReplace };
}

/** Concrete class name, for widget labels only (never for classification). */
function classOf(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const ctor = Object.getPrototypeOf(value)?.constructor;
  return typeof ctor?.name === "string" ? ctor.name : "";
}

function clip(text: string): string {
  const single = text.replace(/\n/g, "⏎");
  return single.length > TEXT_CLIP ? `${single.slice(0, TEXT_CLIP)}…` : single;
}

interface ReplaceRow {
  from: number;
  to: number;
  what: string;
}

export interface InspectPreviewOptions {
  domFocus: boolean;
  limit?: number;
  /**
   * Rendered inline set from the InlineRevealPlugin. A mounted caller passes
   * `view.plugin(inlineDecorations)?.decorations`; without it the build's
   * inline slice (or its whole set) is reported.
   */
  inline?: DecorationSet;
  /** Rendered atomic ranges, if the caller has them. */
  atomic?: DecorationSet;
  /**
   * Mounted view. When given, the report reads the decorations and atoms the
   * view actually renders through its facets instead of trusting the build.
   */
  view?: EditorView;
}

/** Every preview decoration set the view actually renders: the block tier's
 *  field output and the inline tier's viewport projection. */
function renderedSets(view: EditorView): DecorationSet[] {
  const sets: DecorationSet[] = [];
  const block = view.state.field(livePreviewField, false);
  if (block) sets.push(block.blockDecorations);
  const inline = view.plugin(inlineDecorations);
  if (inline) sets.push(inline.decorations);
  return sets;
}

/** Every preview atomic range the view actually enforces. */
function renderedAtomics(view: EditorView): DecorationSet[] {
  const sets: DecorationSet[] = [];
  const block = view.state.field(livePreviewField, false);
  if (block) sets.push(block.blockAtomicRanges);
  const inline = view.plugin(inlineDecorations);
  if (inline) sets.push(inline.atomicRanges);
  return sets;
}

/**
 * Summarize what the preview actually rendered for `state`. `limit` bounds the
 * concealed rows (the list is the only part that grows with the viewport);
 * `total`/`truncated` keep a clamped answer honest.
 *
 * Backward compatible: with only `build` it reports the build's own sets.
 * A mounted caller passes `inline` (or the whole `view`) so the report follows
 * the rendered InlineRevealPlugin + BlockPreviewField output instead of the
 * cache.
 */
export function inspectPreview(
  state: EditorState,
  build: PreviewBuild,
  options: InspectPreviewOptions,
): PreviewInspection {
  const atomicSets = options.view
    ? renderedAtomics(options.view)
    : [options.atomic ?? build.atomicRanges];
  const atomicKeys = new Set<string>();
  for (const set of atomicSets) {
    set.between(0, 1e9, (from, to) => {
      atomicKeys.add(`${from}:${to}`);
    });
  }

  let sources: DecorationSet[];
  if (options.view) {
    sources = renderedSets(options.view);
  } else {
    const split = build as Partial<PreviewBuild>;
    const inline = options.inline ?? split.inlineDecorations ?? build.decorations;
    const block = split.blockDecorations ?? build.decorations;
    // A legacy build has one set: walking it twice would double every count.
    sources = inline === block ? [inline] : [inline, block];
  }

  const counts = {
    lines: 0,
    marks: 0,
    replaces: 0,
    points: 0,
    concealed: 0,
    atomic: atomicKeys.size,
  };
  const concealedAll: ConcealedRow[] = [];
  /** Only real replace spans take part in the overlap check: a widget anchor
   *  legitimately sits inside a block's span, and lines/marks are not replaces. */
  const replaceSpans: ReplaceRow[] = [];
  const seen = new Set<string>();

  for (const set of sources) {
    set.between(0, 1e9, (from, to, deco: Decoration) => {
      const { widget, isReplace } = runtimeFields(deco);
      const cls =
        typeof (deco.spec as { class?: unknown }).class === "string"
          ? ((deco.spec as { class?: string }).class as string)
          : "";
      const key = `${from}:${to}:${isReplace ? "r" : widget ? "w" : widget === null && from === to ? "l" : "m"}:${cls}:${
        widget ? classOf(widget) : ""
      }`;
      if (seen.has(key)) return;
      seen.add(key);
      if (isReplace) {
        counts.replaces += 1;
        if (widget) {
          replaceSpans.push({ from, to, what: classOf(widget) || "widget" });
          return;
        }
        counts.concealed += 1;
        concealedAll.push({
          line: state.doc.lineAt(from).number,
          from,
          to,
          text: clip(state.sliceDoc(from, to)),
          atomic: atomicKeys.has(`${from}:${to}`),
        });
        replaceSpans.push({ from, to, what: "hide" });
        return;
      }
      if (widget) {
        counts.points += 1;
        return;
      }
      // Marks are never empty; a zero-width, widget-less decoration can only be
      // a line decoration.
      if (from === to) counts.lines += 1;
      else counts.marks += 1;
    });
  }

  const sorted = [...replaceSpans].sort((a, b) => a.from - b.from || a.to - b.to);
  const overlaps: ReplaceOverlap[] = [];
  // Track the furthest end seen so far: sorted by start, any earlier range that
  // still reaches past this one's start is an overlap.
  let reach: ReplaceRow | null = null;
  for (const row of sorted) {
    if (reach && row.from < reach.to) {
      if (overlaps.length < OVERLAP_CLIP) {
        overlaps.push({
          first: { from: reach.from, to: reach.to, what: reach.what },
          second: { from: row.from, to: row.to, what: row.what },
        });
      }
    }
    if (!reach || row.to > reach.to) reach = row;
  }

  const head = state.selection.main.head;
  const cursorLine = state.doc.lineAt(head);
  const cursorMarks: string[] = [];
  const seenCursor = new Set<string>();
  for (const set of sources) {
    set.between(cursorLine.from, cursorLine.to, (from, to, deco) => {
      const { widget, isReplace } = runtimeFields(deco);
      if (isReplace || widget || from === to) return;
      const spec: { class?: unknown } = deco.spec;
      if (typeof spec.class === "string" && spec.class.length > 0) {
        const key = `${from}:${to}:${spec.class}`;
        if (seenCursor.has(key)) return;
        seenCursor.add(key);
        cursorMarks.push(spec.class);
      }
    });
  }

  const limit = Math.max(0, options.limit ?? 20);
  const rows = concealedAll.slice(0, limit);
  return {
    focus: {
      built: build.hasFocus,
      dom: options.view ? options.view.hasFocus : options.domFocus,
    },
    renderMode: state.facet(renderModeFacet),
    mode: build.mode,
    complete: build.complete,
    window: build.window,
    counts,
    cursor: {
      line: cursorLine.number,
      column: head - cursorLine.from + 1,
      head,
      concealed: concealedAll.some((row) => row.line === cursorLine.number),
      marks: cursorMarks,
    },
    concealed: {
      items: rows,
      total: concealedAll.length,
      truncated: concealedAll.length > rows.length,
    },
    overlaps,
  };
}
