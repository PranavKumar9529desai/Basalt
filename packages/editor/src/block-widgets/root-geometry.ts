/**
 * Caret-geometry guard for the block-widget frame.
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
 * The kernel returns one frame per widget (`frame-theme.ts`), so the frame is
 * the only widget element whose margin matters: a content root's margin sits
 * inside the frame and is measured. The invariant is documented in
 * `packages/editor/README.md` ("Block widget geometry") and enforced statically
 * by the oxlint rule `basalt/no-vertical-margin-in-editor-theme`. This dev-only
 * probe closes what the static rule cannot see: margins from a plain
 * stylesheet, margins set inline, and third-party plugin specifications.
 */
const reported = new Set<string>();

/** Dev-only probe for the kernel frame. Call it from the kernel's `toDOM`; the
 *  caller gates on `import.meta.env.DEV`. */
export function warnOnBlockFrameVerticalMargin(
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
      `[basalt] block widget "${specId}" is measured through a frame with ` +
        `vertical margins (margin-top: ${top}px, margin-bottom: ${bottom}px). ` +
        `CodeMirror's HeightMap measures the frame's border box and ignores ` +
        `margins, so clicks land one line low and arrow keys skip lines. Keep ` +
        `the frame's margin at 0 and put the widget's rhythm in padding on its ` +
        `content root (packages/editor/README.md, "Block widget geometry").`,
    );
  }, 0);
}