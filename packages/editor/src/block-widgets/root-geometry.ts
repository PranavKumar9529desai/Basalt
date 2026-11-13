/**
 * Caret-geometry guard for block-widget roots.
 *
 * CodeMirror builds its HeightMap from each measured child's
 * `getBoundingClientRect().height` — the border box. A vertical CSS `margin` on
 * the element a block widget returns is therefore invisible to the map while it
 * does push the DOM down:
 *
 *  - `posAtCoords()` resolves a click one line (or more) below the line clicked,
 *    so the user must click above the line to place the caret on it;
 *  - `moveVertically()` (arrow keys) looks up a y computed from real DOM coords
 *    in the shifted map and skips lines, cumulatively per widget.
 *
 * The invariant is documented in `packages/editor/README.md` ("Block widget
 * geometry") and enforced statically by the oxlint rule
 * `basalt/no-vertical-margin-in-editor-theme`. This dev-only probe closes what
 * the static rule cannot see on a widget root: margins from a plain stylesheet,
 * margins set inline, and third-party plugin specs.
 */
const reported = new Set<string>();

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
    if (!el.isConnected || reported.has(specId)) return;
    const style = getComputedStyle(el);
    const top = Number.parseFloat(style.marginTop) || 0;
    const bottom = Number.parseFloat(style.marginBottom) || 0;
    if (top === 0 && bottom === 0) return;
    reported.add(specId);
    console.error(
      `[basalt] block widget "${specId}" has vertical margins ` +
        `(margin-top: ${top}px, margin-bottom: ${bottom}px). CodeMirror's ` +
        `HeightMap measures the border box and ignores margins, so clicks land ` +
        `one line low and arrow keys skip lines. Use padding on a wrapper root ` +
        `(packages/editor/README.md, "Block widget geometry").`,
    );
  }, 0);
}
