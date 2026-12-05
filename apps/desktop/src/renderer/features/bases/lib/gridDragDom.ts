import { DisposableStore } from "@workspace/utils";
import type { GridCardSnapshot, PendingDragSession } from "./gridDragTypes";

const CARD_CONTROL_SELECTOR = [
  'button:not([data-card-surface="true"])',
  "a",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  '[role="button"]:not([data-card-surface="true"])',
  "[data-card-no-drag]",
].join(", ");

/** Parse the current CSS 2D translation (in px) from a computed transform string. */
export function parseTransformTranslate(transform: string): { tx: number; ty: number } {
  if (!transform || transform === "none") return { tx: 0, ty: 0 };
  const match = /^(matrix|matrix3d)\(([^)]+)\)$/.exec(transform);
  if (!match) return { tx: 0, ty: 0 };
  const parts = match[2].split(",").map((value) => Number.parseFloat(value.trim()));
  const [xi, yi] = match[1] === "matrix" ? [4, 5] : [12, 13];
  const tx = parts[xi];
  const ty = parts[yi];
  return Number.isFinite(tx) && Number.isFinite(ty) ? { tx, ty } : { tx: 0, ty: 0 };
}

/** Return true when `target` is an interactive control inside `cardRoot` rather than the card surface. */
export function isCardControlTarget(target: EventTarget | null, cardRoot: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const control = target.closest(CARD_CONTROL_SELECTOR);
  return control !== null && control !== cardRoot && cardRoot.contains(control);
}

/** Snapshot every rendered card slot, compensating for active FLIP transforms. */
export function snapshotGridCards(container: HTMLElement | null): GridCardSnapshot[] {
  if (!container) return [];
  const cards: GridCardSnapshot[] = [];
  for (const card of container.querySelectorAll<HTMLElement>("[data-grid-card-key]")) {
    const path = card.dataset.gridCardKey;
    if (!path) continue;
    const rect = card.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const { tx, ty } = parseTransformTranslate(window.getComputedStyle(card).transform);
    cards.push({
      path,
      left: rect.left - tx,
      top: rect.top - ty,
      width: rect.width,
      height: rect.height,
    });
  }
  return cards;
}

/** Attach global window listeners for an active or pending grid drag session. */
export function attachGridDragListeners(
  session: PendingDragSession,
  onMove: (event: PointerEvent) => void,
  onUp: () => void,
  onCancel: () => void,
): () => void {
  const disposables = new DisposableStore();
  const listeners: Array<readonly [keyof WindowEventMap, EventListener]> = [
    ["pointermove", onMove as EventListener],
    ["pointerup", onUp],
    ["pointercancel", onCancel],
    ["blur", onCancel],
    ["keydown", ((e: KeyboardEvent) => e.key === "Escape" && onCancel()) as EventListener],
    ["selectstart", (e: Event) => session.active && e.preventDefault()],
  ];
  for (const [type, listener] of listeners) disposables.addEventListener(window, type, listener);
  return () => disposables.dispose();
}

function swallowClickAfterDrag(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/** Suppress the synthetic click emitted right after a completed drag release. */
export function scheduleClickSwallow(
  timerRef: { current: ReturnType<typeof setTimeout> | null },
): void {
  window.addEventListener("click", swallowClickAfterDrag, { capture: true, once: true });
  if (timerRef.current !== null) clearTimeout(timerRef.current);
  timerRef.current = setTimeout(() => {
    timerRef.current = null;
    window.removeEventListener("click", swallowClickAfterDrag, true);
  }, 0);
}

/** Clear any pending post-drag click-swallow listener and timer on unmount. */
export function clearClickSwallow(
  timerRef: { current: ReturnType<typeof setTimeout> | null },
): void {
  if (timerRef.current !== null) {
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }
  window.removeEventListener("click", swallowClickAfterDrag, true);
}
