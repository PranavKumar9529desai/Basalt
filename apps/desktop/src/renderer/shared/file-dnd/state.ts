/** How far the pointer must travel before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 5;

/** After a real drag, the browser fires a `click` on the drop target —
 *  swallow it so a drop doesn't also open/select the thing under the cursor. */
export function swallowClickAfterDrag(e: MouseEvent): void {
  e.stopPropagation();
  e.preventDefault();
}
