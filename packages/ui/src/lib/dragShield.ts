import { DRAG_SHIELD_SELECTOR } from "./dom-hit";

const SHIELD_CLASS =
  "fixed inset-0 z-[99] cursor-grabbing select-none pointer-events-auto";

let holders = 0;
let createdShield: HTMLElement | null = null;

/**
 * Ref-counted hold on the one global drag shield. A shield mounted by another
 * gesture is adopted, keeping a sash drag to the existing full-viewport veil.
 */
export function acquireDragShield(): () => void {
  if (typeof document === "undefined") return () => {};

  holders += 1;
  if (holders === 1) {
    const existing = document.querySelector<HTMLElement>(DRAG_SHIELD_SELECTOR);
    if (existing) {
      createdShield = null;
    } else {
      const shield = document.createElement("div");
      shield.setAttribute("data-drag-shield", "");
      shield.setAttribute("aria-hidden", "true");
      shield.className = SHIELD_CLASS;
      document.body.appendChild(shield);
      createdShield = shield;
    }
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders === 0) {
      createdShield?.remove();
      createdShield = null;
    }
  };
}
