import { reorderIds } from "@workspace/ui/components/searchable-picker";
import { targetIndexForSlots, type DragSlot } from "@workspace/ui/lib/dragTarget";

export interface PickerReorderArgs<T extends { readonly id: string }> {
  readonly pointerDown: PointerEvent;
  readonly fromIndex: number;
  readonly listEl: HTMLElement;
  readonly active: readonly T[];
  readonly onReorder: (ids: readonly string[], ordered: readonly T[]) => void;
}

/** Pointer drag-reorder for the active section of a native picker. */
export function beginPickerReorder<T extends { readonly id: string }>(
  args: PickerReorderArgs<T>,
): (() => void) | null {
  const { pointerDown, fromIndex, listEl, active: initial, onReorder } = args;
  if (pointerDown.button !== 0 || initial.length <= 1) return null;
  pointerDown.preventDefault();
  pointerDown.stopPropagation();
  const active = [...initial];
  const startX = pointerDown.clientX;
  const startY = pointerDown.clientY;
  let from = fromIndex;
  let activated = false;
  let ghost: HTMLElement | null = null;
  let frozenSlots: DragSlot[] = [];
  const removeGhost = () => {
    ghost?.remove();
    ghost = null;
  };
  const handleMove = (moveEvent: PointerEvent) => {
    if (!activated) {
      if (
        Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 4
      ) {
        return;
      }
      activated = true;
      frozenSlots = Array.from(
        listEl.querySelectorAll<HTMLElement>("[data-picker-active-index]"),
      ).map((row) => {
        const rect = row.getBoundingClientRect();
        return { start: rect.top, size: rect.height };
      });
      const source = listEl.querySelector<HTMLElement>(
        `[data-picker-active-index="${from}"]`,
      );
      if (!source) return;
      const rect = source.getBoundingClientRect();
      ghost = source.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("data-reflow-key");
      ghost.setAttribute("aria-hidden", "true");
      for (const el of ghost.querySelectorAll("[id]")) {
        el.removeAttribute("id");
      }
      ghost.style.position = "fixed";
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      ghost.style.pointerEvents = "none";
      ghost.style.zIndex = "80";
      ghost.style.background = "var(--sat-surface-3)";
      ghost.style.borderRadius = "var(--sat-radius-sm)";
      document.body.appendChild(ghost);
    }
    if (ghost) {
      ghost.style.transform = `translate(${moveEvent.clientX - startX}px, ${moveEvent.clientY - startY}px)`;
    }
    const target = targetIndexForSlots(frozenSlots, moveEvent.clientY, from);
    if (target !== from) {
      const ids = reorderIds(
        active.map((item) => item.id),
        from,
        target,
      );
      const byId = new Map(active.map((item) => [item.id, item]));
      const reordered = ids
        .map((id) => byId.get(id))
        .filter((item): item is T => Boolean(item));
      active.splice(0, active.length, ...reordered);
      from = target;
      onReorder(ids, active.map((item) => ({ ...item })));
    }
  };
  const cleanup = () => {
    removeGhost();
    document.removeEventListener("pointermove", handleMove);
    document.removeEventListener("pointerup", cleanup);
    document.removeEventListener("pointercancel", cleanup);
  };
  document.addEventListener("pointermove", handleMove);
  document.addEventListener("pointerup", cleanup);
  document.addEventListener("pointercancel", cleanup);
  return cleanup;
}
