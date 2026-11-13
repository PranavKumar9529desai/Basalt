/**
 * Caret-geometry guard for measured editor geometry.
 *
 * CodeMirror builds its HeightMap from each measured child's
 * `getBoundingClientRect().height` — the border box. A vertical CSS `margin` on
 * a `.cm-line` or on the element a block widget returns is therefore invisible
 * to the map while it does push the DOM down:
 *
 *  - `posAtCoords()` resolves a click one line (or more) below the line clicked,
 *    so the user must click above the line to place the caret on it;
 *  - `moveVertically()` (arrow keys) looks up a y computed from real DOM coords
 *    in the shifted map and skips lines, cumulatively per widget.
 *
 * The invariant is documented in `packages/editor/README.md` ("Block widget
 * geometry") and enforced statically by the oxlint rule
 * `basalt/no-vertical-margin-in-editor-theme`. These dev-only probes close the
 * holes the static rule cannot see: margins from a plain stylesheet
 * (`editor.css`), margins set inline by a widget, third-party plugin specs, and
 * `WidgetType`s that never pass through the block-widget kernel.
 */
import { EditorView, ViewPlugin } from "@codemirror/view";

/** Spec ids already reported, so a broken widget logs once, not per mount. */
const reportedRoots = new Set<string>();
/** Line class signatures already reported. */
const reportedLines = new Set<string>();

function verticalMargins(el: HTMLElement): { top: number; bottom: number } {
  const style = getComputedStyle(el);
  return {
    top: Number.parseFloat(style.marginTop) || 0,
    bottom: Number.parseFloat(style.marginBottom) || 0,
  };
}

function warn(what: string, top: number, bottom: number): void {
  console.error(
    `[basalt] ${what} has vertical margins (margin-top: ${top}px, ` +
      `margin-bottom: ${bottom}px). CodeMirror's HeightMap measures the border ` +
      `box and ignores margins, so clicks land one line low and arrow keys skip ` +
      `lines. Use padding on a wrapper root or line-height ` +
      `(packages/editor/README.md, "Block widget geometry").`,
  );
}

/** Dev-only probe for the element a block widget returns. Call it from the
 *  kernel's `toDOM`; the caller gates on `import.meta.env.DEV`. */
export function warnOnBlockRootVerticalMargin(
  el: HTMLElement,
  specId: string,
): void {
  // `toDOM()` returns before CodeMirror attaches the element; getComputedStyle
  // on a detached node reports no margins, so measure after the current task
  // (CM completes the DOM insert synchronously). A timer, not rAF: rAF stalls
  // when the window is occluded, which would silently skip the check.
  setTimeout(() => {
    if (!el.isConnected || reportedRoots.has(specId)) return;
    const { top, bottom } = verticalMargins(el);
    if (top === 0 && bottom === 0) return;
    reportedRoots.add(specId);
    warn(`block widget "${specId}"`, top, bottom);
  }, 0);
}

/** One-shot sweep over the rendered lines' class combinations. Catches margins
 *  added to `.cm-line` itself (base theme or `editor.css`) and to decorated
 *  lines no block widget owns (headings, callout lines). Limited to the lines
 *  rendered at mount — a tripwire, not a proof. */
export function warnOnLineVerticalMargins(view: EditorView): void {
  const seen = new Set<string>();
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>(".cm-line")) {
    const signature = el.className;
    if (seen.has(signature)) continue;
    seen.add(signature);
    if (reportedLines.has(signature)) continue;
    const { top, bottom } = verticalMargins(el);
    if (top === 0 && bottom === 0) continue;
    reportedLines.add(signature);
    warn(`.cm-line (${signature})`, top, bottom);
  }
}

/** Base-group extension: one scheduled sweep per editor view, dev only. */
export const lineGeometryGuard = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      if (!import.meta.env?.DEV) return;
      setTimeout(() => warnOnLineVerticalMargins(view), 0);
    }
  },
);
