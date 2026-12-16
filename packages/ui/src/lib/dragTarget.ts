/** Pure 1-D drag hit-testing over frozen slot geometry. */

export interface DragSlot {
  /** Leading edge of the slot in pointer coordinates. */
  start: number;
  /** Slot extent along the drag axis. */
  size: number;
}

export const DRAG_HYSTERESIS_PX = 6;

function midpoint(slot: DragSlot): number {
  return slot.start + slot.size / 2;
}

/**
 * The slot index a pointer currently targets. Slots are measured once at
 * drag start and re-measured only there: live rects move as the preview
 * reorders and as survivors slide, so testing against them feeds the
 * animation back into detection and the target oscillates. A change of
 * target additionally requires the pointer to clear the separating
 * midpoint by a hysteresis margin, so jitter around a midpoint cannot
 * flip the target back and forth.
 */
export function targetIndexForSlots(
  slots: readonly DragSlot[],
  pointer: number,
  currentTarget: number,
  hysteresisPx: number = DRAG_HYSTERESIS_PX,
): number {
  if (slots.length === 0) return 0;
  let raw = 0;
  slots.forEach((slot, index) => {
    if (pointer >= midpoint(slot)) raw = index;
  });
  if (raw === currentTarget || currentTarget < 0 || currentTarget >= slots.length) return raw;
  if (raw > currentTarget) {
    return pointer >= midpoint(slots[raw]!) + hysteresisPx ? raw : currentTarget;
  }
  return pointer <= midpoint(slots[currentTarget]!) - hysteresisPx ? raw : currentTarget;
}
