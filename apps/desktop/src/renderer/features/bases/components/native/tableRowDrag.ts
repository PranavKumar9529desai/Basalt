/**
 * Table row drag controller binding (ADR-0151) kept out of the table grid
 * module so the grid stays within the file budget.
 */
import type { BaseCellValue } from "../../types";
import type { GroupSegment } from "../../lib/sparseIndexSpace";
import {
  createPointerDragController,
  type PointerDragController,
} from "./pointerDrag";

export interface TableRowDragBinding {
  readonly controller: PointerDragController;
  readonly root: HTMLElement;
  readonly scrollEl: HTMLElement;
  readonly getGroupValue: (groupId: string) => BaseCellValue | null;
}

export interface TableRowDragHandle {
  bind(root: HTMLElement, scrollEl: HTMLElement): TableRowDragBinding;
  destroy(): void;
}

export function createTableRowDrag(
  getSegments: () => readonly GroupSegment[],
): TableRowDragHandle {
  const controller = createPointerDragController();
  const getGroupValue = (groupId: string): BaseCellValue | null =>
    getSegments().find((segment) => segment.group?.id === groupId)?.group
      ?.key ?? null;
  return {
    bind(root, scrollEl) {
      return { controller, root, scrollEl, getGroupValue };
    },
    destroy() {
      controller.destroy();
    },
  };
}
