// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutAudit } from "./layoutAudit";

function mockRect(
  el: Element,
  rect: { x?: number; y?: number; width: number; height: number },
): void {
  const x = rect.x ?? 0;
  const y = rect.y ?? 0;
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      x,
      y,
      left: x,
      top: y,
      right: x + rect.width,
      bottom: y + rect.height,
      width: rect.width,
      height: rect.height,
      toJSON: () => ({}),
    }),
  });
}

function mockScrollSizes(
  el: Element,
  clientWidth: number,
  scrollWidth: number,
): void {
  Object.defineProperty(el, "clientWidth", {
    configurable: true,
    value: clientWidth,
  });
  Object.defineProperty(el, "scrollWidth", {
    configurable: true,
    value: scrollWidth,
  });
}

function mountQuickSwitcherFixture(): {
  dialog: HTMLElement;
  listbox: HTMLElement;
  row1: HTMLElement;
  row2: HTMLElement;
} {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  mockRect(dialog, { x: 100, y: 80, width: 600, height: 400 });

  const input = document.createElement("input");
  input.setAttribute("aria-controls", "quick-switcher-results");
  mockRect(input, { x: 116, y: 96, width: 568, height: 36 });
  dialog.appendChild(input);

  const listbox = document.createElement("div");
  listbox.id = "quick-switcher-results";
  listbox.setAttribute("role", "listbox");
  listbox.style.overflowY = "auto";
  listbox.style.overflowX = "hidden";
  mockRect(listbox, { x: 116, y: 140, width: 568, height: 240 });
  mockScrollSizes(listbox, 568, 568);

  const row1 = document.createElement("button");
  row1.setAttribute("role", "option");
  row1.style.lineHeight = "20px";
  row1.style.padding = "8px 12px";
  row1.textContent = "Very long wrapped filename";
  mockRect(row1, { x: 120, y: 144, width: 560, height: 60 });
  mockScrollSizes(row1, 560, 560);

  const row2 = document.createElement("button");
  row2.setAttribute("role", "option");
  row2.style.lineHeight = "20px";
  row2.style.padding = "8px 12px";
  row2.textContent = "Second note";
  mockRect(row2, { x: 120, y: 208, width: 560, height: 42 });
  mockScrollSizes(row2, 560, 560);

  listbox.appendChild(row1);
  listbox.appendChild(row2);
  dialog.appendChild(listbox);
  document.body.appendChild(dialog);
  return { dialog, listbox, row1, row2 };
}

describe("layoutAudit tool", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("throws for unknown surface names", () => {
    expect(() => layoutAudit({ surface: "unknown" })).toThrow(
      /unknown surface "unknown"/,
    );
  });

  it("reports clean wrapped rows with zero overflow", () => {
    mountQuickSwitcherFixture();
    const res = layoutAudit({ surface: "quick-switcher" }) as {
      mounted: boolean;
      ok: boolean;
      counts: Record<string, number>;
    };
    expect(res.mounted).toBe(true);
    expect(res.ok).toBe(true);
    expect(res.counts.horizontalOverflow).toBe(0);
    expect(res.counts.overlappingSiblings).toBe(0);
    expect(res.counts.wrappedRows).toBe(1);
  });

  it("flags horizontal overflow on overflow-x: auto containers", () => {
    const { listbox } = mountQuickSwitcherFixture();
    listbox.style.overflowX = "auto";
    mockScrollSizes(listbox, 568, 740);

    const res = layoutAudit({ surface: "quick-switcher" }) as {
      ok: boolean;
      counts: Record<string, number>;
    };
    expect(res.ok).toBe(false);
    expect(res.counts.horizontalOverflow).toBe(1);
  });

  it("ignores intentional overflow-x: hidden truncation unless clipped bleed", () => {
    const { listbox } = mountQuickSwitcherFixture();
    listbox.style.overflowX = "hidden";
    mockScrollSizes(listbox, 568, 740);

    const res = layoutAudit({ surface: "quick-switcher" }) as {
      ok: boolean;
      counts: Record<string, number>;
    };
    expect(res.ok).toBe(true);
    expect(res.counts.horizontalOverflow).toBe(0);
  });

  it("flags overlapping sibling rows", () => {
    const { row2 } = mountQuickSwitcherFixture();
    mockRect(row2, { x: 120, y: 170, width: 560, height: 42 });

    const res = layoutAudit({ surface: "quick-switcher" }) as {
      ok: boolean;
      counts: Record<string, number>;
    };
    expect(res.ok).toBe(false);
    expect(res.counts.overlappingSiblings).toBe(1);
  });

  it("flags zero-size interactive controls", () => {
    const { dialog } = mountQuickSwitcherFixture();
    const badBtn = document.createElement("button");
    mockRect(badBtn, { x: 120, y: 100, width: 0, height: 24 });
    dialog.appendChild(badBtn);

    const res = layoutAudit({ surface: "quick-switcher" }) as {
      ok: boolean;
      counts: Record<string, number>;
    };
    expect(res.ok).toBe(false);
    expect(res.counts.zeroSizeInteractive).toBe(1);
  });

  it("audits bookmarks rows and reports animation, ghost and indicator geometry", () => {
    const tree = document.createElement("div");
    tree.dataset.bookmarkTree = "true";
    mockRect(tree, { x: 10, y: 20, width: 280, height: 300 });
    for (let index = 0; index < 2; index += 1) {
      const row = document.createElement("div");
      row.dataset.bookmarkRow = "true";
      row.style.lineHeight = "20px";
      row.textContent = `Bookmark ${index}`;
      mockRect(row, { x: 12, y: 24 + index * 32, width: 260, height: 28 });
      const animation = {
        id: "bookmark-reflow",
        playState: "running",
        currentTime: 30,
        effect: {
          target: row,
          getComputedTiming: () => ({ duration: 160, iterations: 1 }),
        },
      } as unknown as Animation;
      Object.defineProperty(row, "getAnimations", {
        configurable: true,
        value: () => [animation],
      });
      tree.appendChild(row);
    }
    const ghost = document.createElement("div");
    ghost.dataset.fileDragGhost = "";
    mockRect(ghost, { x: 40, y: 50, width: 140, height: 22 });
    const indicator = document.createElement("div");
    indicator.dataset.testid = "bookmark-drop-indicator";
    mockRect(indicator, { x: 12, y: 100, width: 260, height: 2 });
    const shield = document.createElement("div");
    shield.dataset.dragShield = "";
    mockRect(shield, { x: 0, y: 0, width: 800, height: 600 });
    document.body.append(tree, ghost, indicator, shield);

    const res = layoutAudit({ surface: "bookmarks" }) as {
      mounted: boolean;
      box: { x: number; width: number };
      counts: Record<string, number>;
      animationCount: number;
      animations: Array<Record<string, unknown>>;
      dragGhosts: Array<{ kind: string; box: unknown }>;
      dropIndicators: Array<{ kind: string; box: unknown }>;
      dragShield: { present: boolean; box: unknown };
    };
    expect(res.mounted).toBe(true);
    expect(res.box).toEqual({ x: 10, y: 20, width: 280, height: 300 });
    expect(res.counts.rows).toBe(2);
    expect(res.animationCount).toBe(2);
    expect(res.animations[0]).toMatchObject({
      name: "bookmark-reflow",
      kind: "waapi",
      playState: "running",
      box: { x: 12, y: 24, width: 260, height: 28 },
    });
    expect(res.dragGhosts[0]).toMatchObject({
      kind: "file",
      box: { x: 40, y: 50, width: 140, height: 22 },
    });
    expect(res.dropIndicators[0]).toMatchObject({
      kind: "bookmark-drop",
      box: { x: 12, y: 100, width: 260, height: 2 },
    });
    expect(res.dragShield).toEqual({
      present: true,
      box: { x: 0, y: 0, width: 800, height: 600 },
    });
  });

  it("resolves recent, insert-menu, table-picker and dialog surfaces", () => {
    const scroll = document.createElement("div");
    mockRect(scroll, { x: 0, y: 0, width: 260, height: 400 });
    const list = document.createElement("ul");
    for (const path of ["a.md", "b.md"]) {
      const li = document.createElement("li");
      li.dataset.recentPath = path;
      li.style.lineHeight = "20px";
      li.textContent = path;
      mockRect(li, { x: 4, y: 8, width: 248, height: 28 });
      list.appendChild(li);
    }
    scroll.appendChild(list);

    const menu = document.createElement("div");
    menu.className = "basalt-insert-menu";
    menu.setAttribute("role", "listbox");
    mockRect(menu, { x: 20, y: 20, width: 300, height: 200 });
    for (let index = 0; index < 2; index += 1) {
      const row = document.createElement("div");
      row.dataset.insertIndex = String(index);
      row.setAttribute("role", "option");
      row.setAttribute("aria-label", `Item ${index}`);
      row.style.lineHeight = "18px";
      mockRect(row, { x: 24, y: 24 + index * 30, width: 120, height: 24 });
      menu.appendChild(row);
    }

    const hiddenGrid = document.createElement("div");
    hiddenGrid.className = "prompt-grid";
    hiddenGrid.dataset.menuGrid = "";
    hiddenGrid.style.display = "none";
    const hiddenCell = document.createElement("div");
    hiddenCell.className = "prompt-grid-cell";
    mockRect(hiddenCell, { x: 0, y: 0, width: 20, height: 20 });
    hiddenGrid.appendChild(hiddenCell);

    const grid = document.createElement("div");
    grid.className = "prompt-grid";
    grid.dataset.menuGrid = "";
    mockRect(grid, { x: 30, y: 40, width: 180, height: 100 });
    for (let index = 0; index < 2; index += 1) {
      const cell = document.createElement("div");
      cell.className = "prompt-grid-cell";
      cell.setAttribute("role", "option");
      cell.style.lineHeight = "18px";
      mockRect(cell, { x: 32 + index * 24, y: 50, width: 22, height: 22 });
      grid.appendChild(cell);
    }

    const firstDialog = document.createElement("div");
    firstDialog.setAttribute("role", "dialog");
    mockRect(firstDialog, { x: 100, y: 100, width: 400, height: 300 });
    const hiddenDialog = document.createElement("div");
    hiddenDialog.setAttribute("role", "dialog");
    hiddenDialog.style.display = "none";
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "alertdialog");
    mockRect(dialog, { x: 120, y: 80, width: 420, height: 320 });
    const row = document.createElement("button");
    mockRect(row, { x: 130, y: 90, width: 100, height: 24 });
    dialog.appendChild(row);

    document.body.append(scroll, menu, hiddenGrid, grid, firstDialog, hiddenDialog, dialog);

    const recent = layoutAudit({ surface: "recent" }) as {
      mounted: boolean;
      box: { x: number; width: number };
      counts: Record<string, number>;
    };
    expect(recent.mounted).toBe(true);
    expect(recent.box).toEqual({ x: 0, y: 0, width: 260, height: 400 });
    expect(recent.counts.rows).toBe(2);

    const insert = layoutAudit({ surface: "insert-menu" }) as {
      mounted: boolean;
      counts: Record<string, number>;
    };
    expect(insert.mounted).toBe(true);
    expect(insert.counts.rows).toBe(2);

    const picker = layoutAudit({ surface: "table-picker" }) as {
      mounted: boolean;
      box: { x: number; width: number };
      counts: Record<string, number>;
    };
    expect(picker.mounted).toBe(true);
    expect(picker.box).toEqual({ x: 30, y: 40, width: 180, height: 100 });
    expect(picker.counts.rows).toBe(2);

    const modal = layoutAudit({ surface: "dialog" }) as {
      mounted: boolean;
      box: { x: number; width: number };
    };
    expect(modal.mounted).toBe(true);
    expect(modal.box).toEqual({ x: 120, y: 80, width: 420, height: 320 });
  });

  it("returns motion fields even when a surface is not mounted", () => {
    const res = layoutAudit({ surface: "bookmarks" }) as {
      mounted: boolean;
      animations: unknown[];
      animationCount: number;
      dragGhosts: unknown[];
      dropIndicators: unknown[];
      dragShield: { present: boolean; box: unknown };
    };
    expect(res.mounted).toBe(false);
    expect(res.animations).toEqual([]);
    expect(res.animationCount).toBe(0);
    expect(res.dragGhosts).toEqual([]);
    expect(res.dropIndicators).toEqual([]);
    expect(res.dragShield).toEqual({ present: false, box: null });
  });
});
