import { DRAG_SHIELD_SELECTOR } from "./dom-hit";

const SHIELD_CLASS =
  "fixed inset-0 z-[99] cursor-grabbing select-none pointer-events-auto";
const HOLDER_COUNT_ATTR = "data-drag-shield-holders";

function readHolders(body: HTMLElement): number {
  const raw = Number.parseInt(body.getAttribute(HOLDER_COUNT_ATTR) ?? "0", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function writeHolders(body: HTMLElement, holders: number): void {
  if (holders <= 0) body.removeAttribute(HOLDER_COUNT_ATTR);
  else body.setAttribute(HOLDER_COUNT_ATTR, String(holders));
}

/**
 * Ref-counted hold on the one global drag shield. A shield mounted by another
 * gesture is adopted, keeping a sash drag to the existing full-viewport veil.
 * The DOM body owns the holder count (no module-level mutable state).
 */
export function acquireDragShield(): () => void {
  if (typeof document === "undefined" || !document.body) return () => {};
  const body = document.body;

  const holders = readHolders(body) + 1;
  writeHolders(body, holders);
  if (holders === 1) {
    const existing = document.querySelector<HTMLElement>(DRAG_SHIELD_SELECTOR);
    if (!existing) {
      const shield = document.createElement("div");
      shield.setAttribute("data-drag-shield", "");
      shield.setAttribute("data-drag-shield-owned", "");
      shield.setAttribute("aria-hidden", "true");
      shield.className = SHIELD_CLASS;
      body.appendChild(shield);
    }
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = Math.max(0, readHolders(body) - 1);
    writeHolders(body, next);
    if (next === 0) {
      body
        .querySelector<HTMLElement>("[data-drag-shield][data-drag-shield-owned]")
        ?.remove();
    }
  };
}
