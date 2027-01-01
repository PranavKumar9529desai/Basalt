// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAppRuntime,
  setAppRuntime,
  type AppRuntimeLike,
} from "../../actions/appRuntimeRef";
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../../../features/editor/runtime";
import { overlayState } from "./overlayState";

const hoisted = vi.hoisted(() => ({
  composer: { current: null as unknown },
}));

vi.mock("../../../features/editor", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../features/editor")>();
  return {
    ...actual,
    getComposerStep: () => hoisted.composer.current,
  };
});

function mockRect(
  el: Element,
  rect: { x: number; y: number; width: number; height: number },
): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x: rect.x,
      y: rect.y,
      left: rect.x,
      top: rect.y,
      right: rect.x + rect.width,
      bottom: rect.y + rect.height,
      width: rect.width,
      height: rect.height,
      toJSON: () => ({}),
    }),
  });
}

let controllers: EditorControllerRegistry;
let viewInternals: { measureRequests: unknown[]; measureScheduled: number };

beforeEach(() => {
  controllers = new EditorControllerRegistry();
  installEditorControllerRegistry(controllers);
  viewInternals = { measureRequests: [], measureScheduled: -1 };
  const controller = {
    getView: () => viewInternals,
    activeTab: () => ({ viewType: "markdown", path: "a.md" }),
  };
  controllers.register("l1", controller as never);
  setAppRuntime({
    app: { editorControllers: controllers } as never,
    workspace: {
      activeLeaf: { id: "l1" },
      getAllLeaves: () => [],
    } as never,
    vaultPath: "/vault",
    flush: async () => "clean",
    dispose: () => {},
  } satisfies AppRuntimeLike);
  hoisted.composer.current = null;
});

afterEach(() => {
  document.body.innerHTML = "";
  hoisted.composer.current = null;
  installEditorControllerRegistry(null);
  clearAppRuntime();
});

describe("overlay_state", () => {
  it("reports visible dialogs with role, label and box while skipping hidden ones", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", "Insert table");
    dialog.setAttribute("aria-modal", "true");
    mockRect(dialog, { x: 40, y: 50, width: 240, height: 160 });
    const hiddenWrap = document.createElement("div");
    hiddenWrap.style.display = "none";
    const hidden = document.createElement("div");
    hidden.setAttribute("role", "alertdialog");
    hidden.setAttribute("aria-label", "Hidden alert");
    hiddenWrap.appendChild(hidden);
    const inert = document.createElement("div");
    inert.setAttribute("role", "dialog");
    inert.setAttribute("aria-hidden", "true");
    document.body.append(dialog, hiddenWrap, inert);

    const state = overlayState() as {
      dialogCount: number;
      dialogs: Array<Record<string, unknown>>;
    };
    expect(state.dialogCount).toBe(1);
    expect(state.dialogs[0]).toEqual({
      role: "dialog",
      ariaLabel: "Insert table",
      id: null,
      modal: true,
      box: { x: 40, y: 50, width: 240, height: 160 },
    });
  });

  it("reports insert-menu open state, highlighted row and row boxes", () => {
    const menu = document.createElement("div");
    menu.className = "basalt-insert-menu";
    menu.setAttribute("role", "listbox");
    mockRect(menu, { x: 100, y: 120, width: 320, height: 260 });
    const rows = ["Heading 1", "Table"].map((label, index) => {
      const row = document.createElement("div");
      row.dataset.insertIndex = String(index);
      row.setAttribute("role", "option");
      row.setAttribute("aria-label", label);
      row.setAttribute("aria-selected", String(index === 1));
      if (index === 1) row.classList.add("is-selected");
      mockRect(row, { x: 104, y: 130 + index * 40, width: 120, height: 36 });
      menu.appendChild(row);
      return row;
    });
    document.body.appendChild(menu);

    const openState = overlayState() as {
      insertMenuOpen: boolean;
      insertMenu: {
        open: boolean;
        box: unknown;
        highlightedIndex: number | null;
        highlightedLabel: string | null;
        rows: unknown[];
      };
    };
    expect(openState.insertMenuOpen).toBe(true);
    expect(openState.insertMenu).toMatchObject({
      open: true,
      box: { x: 100, y: 120, width: 320, height: 260 },
      highlightedIndex: 1,
      highlightedLabel: "Table",
    });
    expect(openState.insertMenu.rows).toHaveLength(2);
    expect(openState.insertMenu.rows[1]).toMatchObject({
      index: 1,
      label: "Table",
      selected: true,
      box: { x: 104, y: 170, width: 120, height: 36 },
    });
    expect(rows).toHaveLength(2);

    menu.style.display = "none";
    const closedState = overlayState() as {
      insertMenuOpen: boolean;
      insertMenu: { open: boolean; highlightedIndex: number | null };
    };
    expect(closedState.insertMenuOpen).toBe(false);
    expect(closedState.insertMenu.highlightedIndex).toBeNull();
  });

  it("reports the visible table picker grid, active and selected cells with rects", () => {
    const hiddenGrid = document.createElement("div");
    hiddenGrid.className = "prompt-grid";
    hiddenGrid.dataset.menuGrid = "";
    hiddenGrid.style.display = "none";
    const hiddenCell = document.createElement("div");
    hiddenCell.className = "prompt-grid-cell";
    hiddenGrid.appendChild(hiddenCell);

    const grid = document.createElement("div");
    grid.className = "prompt-grid";
    grid.dataset.menuGrid = "";
    grid.style.setProperty("--prompt-grid-columns", "8");
    mockRect(grid, { x: 50, y: 60, width: 200, height: 120 });
    const title = document.createElement("span");
    title.className = "prompt-grid-title";
    title.textContent = "Insert table";
    const dimension = document.createElement("span");
    dimension.className = "prompt-grid-dimension";
    dimension.textContent = "2 x 1";
    const matrix = document.createElement("div");
    matrix.className = "prompt-grid-matrix";
    mockRect(matrix, { x: 54, y: 90, width: 190, height: 80 });
    const cellEls = ["1 x 1", "2 x 1", "3 x 1"].map((label, index) => {
      const cell = document.createElement("div");
      cell.className = "prompt-grid-cell";
      cell.setAttribute("aria-label", label);
      cell.setAttribute("aria-selected", String(index <= 1));
      cell.dataset.selected = String(index <= 1);
      cell.dataset.active = String(index === 1);
      mockRect(cell, { x: 54 + index * 22, y: 90, width: 20, height: 20 });
      matrix.appendChild(cell);
      return cell;
    });
    grid.append(title, dimension, matrix);
    document.body.append(hiddenGrid, grid);

    const state = overlayState() as {
      tablePickerOpen: boolean;
      tablePicker: {
        open: boolean;
        mountedCount: number;
        title: string | null;
        dimension: string | null;
        columns: number | null;
        activeIndex: number | null;
        activeLabel: string | null;
        activeCell: { box: unknown; index: number } | null;
        selectedCells: Array<{ label: string }>;
        cells: Array<{ index: number; box: unknown }>;
        grid: {
          box: unknown;
          matrixBox: unknown;
          activeIndex: number | null;
          columns: number | null;
          selectedCount: number;
        } | null;
      };
    };
    expect(state.tablePickerOpen).toBe(true);
    expect(state.tablePicker).toMatchObject({
      open: true,
      mountedCount: 2,
      title: "Insert table",
      dimension: "2 x 1",
      columns: 8,
      activeIndex: 1,
      activeLabel: "2 x 1",
    });
    expect(state.tablePicker.activeCell).toMatchObject({
      index: 1,
      box: { x: 76, y: 90, width: 20, height: 20 },
    });
    expect(state.tablePicker.selectedCells.map((cell) => cell.label)).toEqual([
      "1 x 1",
      "2 x 1",
    ]);
    expect(state.tablePicker.cells).toHaveLength(3);
    expect(state.tablePicker.cells[2]?.box).toEqual({
      x: 98,
      y: 90,
      width: 20,
      height: 20,
    });
    expect(state.tablePicker.grid).toMatchObject({
      box: { x: 50, y: 60, width: 200, height: 120 },
      matrixBox: { x: 54, y: 90, width: 190, height: 80 },
      activeIndex: 1,
      columns: 8,
      selectedCount: 2,
    });
    expect(cellEls).toHaveLength(3);

    grid.remove();
    const closed = overlayState() as {
      tablePickerOpen: boolean;
      tablePicker: { open: boolean; mountedCount: number; activeCell: unknown };
    };
    expect(closed.tablePickerOpen).toBe(false);
    expect(closed.tablePicker).toMatchObject({
      open: false,
      mountedCount: 1,
      activeCell: null,
    });
  });

  it("reports composer step state and grid highlight", () => {
    const gridOptions = [
      { id: "1x1", label: "1 x 1", insert: "| |" },
      { id: "2x1", label: "2 x 1", insert: "| |" },
    ];
    hoisted.composer.current = {
      request: {
        sessionId: 7,
        flowId: "insert-table",
        policy: "staged",
        step: {
          id: "table",
          title: "Insert table",
          surface: "grid",
          options: gridOptions,
          gridColumns: 8,
        },
        anchor: { from: 0, to: 0, assoc: 1 },
        index: 1,
        draft: ["Heading"],
        observeRect: () => () => {},
      },
      resolve: () => {},
      rect: {
        x: 10,
        y: 20,
        left: 10,
        top: 20,
        width: 120,
        height: 80,
        right: 130,
        bottom: 100,
        toJSON: () => ({}),
      },
      highlight: 1,
      date: "",
      grid: {
        columns: 8,
        options: gridOptions,
        getHighlight: () => 1,
      },
    };

    const state = overlayState() as {
      composerOpen: boolean;
      composer: Record<string, unknown> | null;
    };
    expect(state.composerOpen).toBe(true);
    expect(state.composer).toMatchObject({
      sessionId: 7,
      flowId: "insert-table",
      policy: "staged",
      stepId: "table",
      title: "Insert table",
      surface: "grid",
      index: 1,
      draft: ["Heading"],
      highlight: 1,
      hasRect: true,
      rect: { x: 10, y: 20, width: 120, height: 80 },
      gridColumns: 8,
      optionCount: 2,
      options: [
        { id: "1x1", label: "1 x 1" },
        { id: "2x1", label: "2 x 1" },
      ],
      grid: { columns: 8, highlight: 1, optionCount: 2 },
    });

    hoisted.composer.current = null;
    const closed = overlayState() as {
      composerOpen: boolean;
      composer: unknown;
    };
    expect(closed.composerOpen).toBe(false);
    expect(closed.composer).toBeNull();
  });

  it("reports requestMeasure freshness for the active editor view", () => {
    const fresh = overlayState() as {
      requestMeasureFresh: boolean | null;
      requestMeasure: {
        editor: boolean;
        pending: number;
        scheduled: number;
        fresh: boolean | null;
      };
    };
    expect(fresh.requestMeasure).toEqual({
      editor: true,
      pending: 0,
      scheduled: -1,
      fresh: true,
    });
    expect(fresh.requestMeasureFresh).toBe(true);

    viewInternals.measureRequests = [{}, {}];
    viewInternals.measureScheduled = 12;
    const pending = overlayState() as {
      requestMeasureFresh: boolean | null;
      requestMeasure: { pending: number; scheduled: number; fresh: boolean | null };
    };
    expect(pending.requestMeasure).toEqual({
      editor: true,
      pending: 2,
      scheduled: 12,
      fresh: false,
    });
    expect(pending.requestMeasureFresh).toBe(false);

    controllers.clear();
    const noEditor = overlayState() as {
      requestMeasureFresh: boolean | null;
      requestMeasure: { editor: boolean; fresh: boolean | null };
    };
    expect(noEditor.requestMeasure.editor).toBe(false);
    expect(noEditor.requestMeasureFresh).toBeNull();
  });
});
