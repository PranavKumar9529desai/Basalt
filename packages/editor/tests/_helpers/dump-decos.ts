/**
 * Diagnostic helper: inspect the `livePreviewField` (PreviewState) decoration
 * output produced by the single-pass decoration engine. Reads the value of the
 * StateField directly off an EditorState — no EditorView required.
 *
 * `dumpDecorations(state)` returns a structured, serializable report:
 *
 *   {
 *     lineClasses: [{ pos, class }],
 *     marks:       [{ from, to, class }],
 *     replaces:    [{ from, to, widget, hidden, atomic }],
 *     codeBlockRanges: [{ from, to }],
 *     complete: boolean,
 *   }
 *
 * It also distinguishes decoration kind (line vs mark vs replace). `widget` is
 * the WidgetType subclass name, or `null` for a widget-less concealment
 * (`hidden: true`, the range leaves the DOM); `atomic` says whether the range
 * is also exposed through `EditorView.atomicRanges`, so cursor motion skips it.
 */

import type { EditorState } from "@codemirror/state";
import type { Decoration, DecorationSet } from "@codemirror/view";
import { buildPreviewState } from "../../src/preview/collector";

export interface ReplaceEntry {
  from: number;
  to: number;
  /** Widget class name, or null for a widget-less concealment. */
  widget: string | null;
  /** True when the range is a widget-less replace: no DOM, text is gone. */
  hidden: boolean;
  /** True when the range is a block replacement (whole-line or a block-level
   *  widget emitted mid-paragraph). */
  block: boolean;
  /** True when the range is an atomic range (cursor motion skips it). */
  atomic: boolean;
}

export interface DecorationReport {
  lineClasses: { pos: number; class: string }[];
  marks: { from: number; to: number; class: string }[];
  replaces: ReplaceEntry[];
  codeBlockRanges: { from: number; to: number }[];
  complete: boolean;
}

/** `from:to` keys of the atomic set, to flag replace entries without reading
 *  the private RangeSet values twice. */
function atomicKeys(set: DecorationSet): Set<string> {
  const keys = new Set<string>();
  set.between(0, 1e9, (from, to) => {
    keys.add(`${from}:${to}`);
  });
  return keys;
}

/** Concrete class name of a decoration (`LineDecoration` / `MarkDecoration` /
 *  the point-decoration subclasses) — CM keeps the constructors internal, but
 *  the prototype name is stable and is how the report tells kinds apart. */
function decorationKind(deco: Decoration): string {
  const ctor = Object.getPrototypeOf(deco)?.constructor;
  return typeof ctor?.name === "string" ? ctor.name : "";
}

/** Collect `[from, to, value]` triples from a DecorationSet into a report,
 * classifying each decoration by its actual kind (line / mark / replace). */
function collect(
  set: DecorationSet,
  out: DecorationReport,
  atomic: Set<string>,
): void {
  set.between(0, 1e9, (from, to, deco: Decoration) => {
    // `Decoration.spec` is untyped in CM; only `class` and `widget` are read.
    const spec = deco.spec;
    const kind = decorationKind(deco);
    const cls = typeof spec.class === "string" ? spec.class : "";
    if (kind === "LineDecoration") {
      out.lineClasses.push({ pos: from, class: cls });
    } else if (kind === "MarkDecoration") {
      out.marks.push({ from, to, class: cls });
    } else {
      // WidgetDecoration / PointDecoration — replaced blocks, and concealment
      // (a replace with no widget at all).
      const widget =
        spec.widget && typeof spec.widget.constructor?.name === "string"
          ? spec.widget.constructor.name
          : null;
      out.replaces.push({
        from,
        to,
        widget,
        hidden: widget === null,
        block: spec.block === true,
        atomic: atomic.has(`${from}:${to}`),
      });
    }
  });
}

/**
 * Build the preview for the whole document and flatten it into a
 * serializable report. Tests assert document-level output; the live editor
 * itself builds windows. `hasFocus` defaults to true: a state-only fixture has
 * no view to blur, and the reveal tests describe a focused editor.
 */
export function dumpDecorations(
  state: EditorState,
  hasFocus = true,
): DecorationReport {
  const preview = buildPreviewState(state, hasFocus);
  const report: DecorationReport = {
    lineClasses: [],
    marks: [],
    replaces: [],
    codeBlockRanges: preview.codeBlockRanges,
    complete: preview.complete,
  };

  collect(preview.decorations, report, atomicKeys(preview.atomicRanges));

  return report;
}

/**
 * Small, terminal-friendly rendering of the report. Handy for attaching to a
 * failed assertion or printing in a debugger.
 */
export function formatDecorationReport(r: DecorationReport): string {
  const parts: string[] = [];
  if (r.lineClasses.length)
    parts.push(
      `lines: ${r.lineClasses.map((x) => `${x.pos}=${x.class}`).join(", ")}`,
    );
  if (r.marks.length)
    parts.push(
      `marks: ${r.marks
        .map((x) => `[${x.from}..${x.to}]=${x.class}`)
        .join(", ")}`,
    );
  if (r.replaces.length)
    parts.push(
      `replaces: ${r.replaces
        .map(
          (x) =>
            `[${x.from}..${x.to}]${x.widget ?? "hide"}${x.atomic ? "*" : ""}`,
        )
        .join(", ")}`,
    );
  if (r.codeBlockRanges.length)
    parts.push(
      `codeBlocks: ${r.codeBlockRanges
        .map((x) => `[${x.from}..${x.to}]`)
        .join(", ")}`,
    );
  parts.push(`complete=${r.complete}`);
  return parts.join(" | ");
}
