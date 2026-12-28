/**
 * `overlay_state` — read open dialogs, the insert menu, the table-size picker,
 * the composer step and CodeMirror measure freshness without mutating them.
 */
import { getComposerStep } from "../../../features/editor";
import { resolveActiveController } from "../../actions/activeEditor";
import { rectBox, rectToBox, type MotionBox } from "./motionEvidence";

export function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden || el.closest('[hidden], [aria-hidden="true"]')) return false;
  let current: HTMLElement | null = el;
  while (current && current !== document.body) {
    const style = getComputedStyle(current);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    ) {
      return false;
    }
    current = current.parentElement;
  }
  return true;
}

interface DialogState {
  role: string | null;
  ariaLabel: string | null;
  id: string | null;
  modal: boolean;
  box: MotionBox | null;
}

export function openDialogs(): DialogState[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"], [role="alertdialog"]'),
  )
    .filter(isElementVisible)
    .map((el) => ({
      role: el.getAttribute("role"),
      ariaLabel: el.getAttribute("aria-label"),
      id: el.id || null,
      modal: el.getAttribute("aria-modal") === "true",
      box: rectBox(el),
    }));
}

interface InsertMenuRow {
  index: number;
  label: string;
  selected: boolean;
  box: MotionBox | null;
}

export function insertMenuState(): {
  open: boolean;
  box: MotionBox | null;
  highlightedIndex: number | null;
  highlightedLabel: string | null;
  rows: InsertMenuRow[];
} {
  const menu = document.querySelector<HTMLElement>(".basalt-insert-menu");
  if (!menu || !isElementVisible(menu)) {
    return {
      open: false,
      box: null,
      highlightedIndex: null,
      highlightedLabel: null,
      rows: [],
    };
  }
  const rows = Array.from(
    menu.querySelectorAll<HTMLElement>("[data-insert-index]"),
  ).map((row) => {
    const index = Number(row.dataset.insertIndex);
    const selected =
      row.getAttribute("aria-selected") === "true" ||
      row.classList.contains("is-selected");
    return {
      index: Number.isFinite(index) ? index : -1,
      label: (
        row.getAttribute("aria-label") ??
        (row.textContent ?? "")
      )
        .trim()
        .slice(0, 80),
      selected,
      box: rectBox(row),
    };
  });
  const active = rows.find((row) => row.selected) ?? null;
  return {
    open: true,
    box: rectBox(menu),
    highlightedIndex: active?.index ?? null,
    highlightedLabel: active?.label ?? null,
    rows,
  };
}

interface TablePickerCell {
  index: number;
  label: string;
  active: boolean;
  selected: boolean;
  box: MotionBox | null;
}

export function tablePickerState(): {
  open: boolean;
  mountedCount: number;
  box: MotionBox | null;
  title: string | null;
  dimension: string | null;
  columns: number | null;
  activeIndex: number | null;
  activeLabel: string | null;
  activeCell: TablePickerCell | null;
  selectedCells: TablePickerCell[];
  cells: TablePickerCell[];
  grid: {
    box: MotionBox | null;
    matrixBox: MotionBox | null;
    activeIndex: number | null;
    columns: number | null;
    selectedCount: number;
  } | null;
} {
  const mounted = Array.from(
    document.querySelectorAll<HTMLElement>(".prompt-grid[data-menu-grid]"),
  );
  const gridEl = mounted.find(isElementVisible) ?? null;
  if (!gridEl) {
    return {
      open: false,
      mountedCount: mounted.length,
      box: null,
      title: null,
      dimension: null,
      columns: null,
      activeIndex: null,
      activeLabel: null,
      activeCell: null,
      selectedCells: [],
      cells: [],
      grid: null,
    };
  }
  const cellEls = Array.from(
    gridEl.querySelectorAll<HTMLElement>(".prompt-grid-cell"),
  );
  const cells: TablePickerCell[] = cellEls.map((cell, index) => ({
    index,
    label: (cell.getAttribute("aria-label") ?? (cell.textContent ?? "")).trim(),
    active:
      cell.dataset.active === "true" ||
      cell.getAttribute("aria-selected") === "true" && cell.dataset.active === undefined,
    selected:
      cell.dataset.selected === "true" ||
      cell.getAttribute("aria-selected") === "true",
    box: rectBox(cell),
  }));
  const activeCell =
    cells.find((cell) => cell.active) ??
    cells.find((cell) => cell.selected) ??
    null;
  const selectedCells = cells.filter((cell) => cell.selected);
  const columnsRaw = gridEl.style.getPropertyValue("--prompt-grid-columns");
  const columnsNum = Number(columnsRaw);
  const matrix = gridEl.querySelector<HTMLElement>(".prompt-grid-matrix");
  const title =
    gridEl.querySelector<HTMLElement>(".prompt-grid-title")?.textContent?.trim() ??
    null;
  const dimension =
    gridEl
      .querySelector<HTMLElement>(".prompt-grid-dimension")
      ?.textContent?.trim() ?? null;
  const columns =
    Number.isFinite(columnsNum) && columnsNum > 0 ? columnsNum : null;
  return {
    open: true,
    mountedCount: mounted.length,
    box: rectBox(gridEl),
    title,
    dimension,
    columns,
    activeIndex: activeCell?.index ?? null,
    activeLabel: activeCell?.label ?? null,
    activeCell,
    selectedCells,
    cells,
    grid: {
      box: rectBox(gridEl),
      matrixBox: rectBox(matrix),
      activeIndex: activeCell?.index ?? null,
      columns,
      selectedCount: selectedCells.length,
    },
  };
}

export interface ComposerStepState {
  sessionId: number;
  flowId: string;
  policy: string;
  stepId: string;
  title: string;
  surface: string;
  index: number;
  draft: string[];
  highlight: number;
  date: string;
  hasRect: boolean;
  rect: MotionBox | null;
  gridColumns: number | null;
  optionCount: number;
  options: Array<{ id: string; label: string }>;
  grid: { columns: number; highlight: number; optionCount: number } | null;
}

export function composerState(): ComposerStepState | null {
  const pending = getComposerStep();
  if (!pending) return null;
  const { request, highlight, date, rect, grid } = pending;
  const { step } = request;
  return {
    sessionId: request.sessionId,
    flowId: request.flowId,
    policy: request.policy,
    stepId: step.id,
    title: step.title,
    surface: step.surface,
    index: request.index,
    draft: [...request.draft],
    highlight,
    date,
    hasRect: rect !== null,
    rect: rect ? rectToBox(rect) : null,
    gridColumns: step.gridColumns ?? grid?.columns ?? null,
    optionCount: step.options.length,
    options: step.options.slice(0, 40).map((option) => ({
      id: option.id,
      label: option.label,
    })),
    grid: grid
      ? {
          columns: grid.columns,
          highlight: grid.getHighlight(),
          optionCount: grid.options.length,
        }
      : null,
  };
}

export interface RequestMeasureState {
  editor: boolean;
  pending: number;
  scheduled: number;
  fresh: boolean | null;
}

export function requestMeasureState(): RequestMeasureState {
  const view = resolveActiveController()?.getView?.() ?? null;
  if (!view) {
    return { editor: false, pending: 0, scheduled: -1, fresh: null };
  }
  const internals = view as unknown as {
    measureRequests?: unknown[];
    measureScheduled?: number;
  };
  const pending = Array.isArray(internals.measureRequests)
    ? internals.measureRequests.length
    : 0;
  const scheduled =
    typeof internals.measureScheduled === "number"
      ? internals.measureScheduled
      : -1;
  const known =
    Array.isArray(internals.measureRequests) ||
    typeof internals.measureScheduled === "number";
  return {
    editor: true,
    pending,
    scheduled,
    fresh: known ? pending === 0 && scheduled === -1 : null,
  };
}

export function overlayState(): unknown {
  const dialogs = openDialogs();
  const insertMenu = insertMenuState();
  const tablePicker = tablePickerState();
  const composer = composerState();
  const requestMeasure = requestMeasureState();
  return {
    dialogs,
    dialogCount: dialogs.length,
    insertMenu,
    insertMenuOpen: insertMenu.open,
    tablePicker,
    tablePickerOpen: tablePicker.open,
    composer,
    composerOpen: composer !== null,
    requestMeasure,
    requestMeasureFresh: requestMeasure.fresh,
  };
}
