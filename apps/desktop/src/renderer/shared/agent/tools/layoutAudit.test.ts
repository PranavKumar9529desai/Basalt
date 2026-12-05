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
});
