// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceItem } from "./WorkspaceItem";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import {
  WorkspaceRoot,
  WorkspaceSplit,
  type SplitDirection,
} from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";

function makeLeaf(id: string): WorkspaceLeaf {
  return new WorkspaceLeaf({
    id,
    viewType: "markdown",
    state: { path: `${id}.md` },
  });
}

function makePane(id: string, leafId = `${id}-leaf`): WorkspaceTabs {
  const pane = new WorkspaceTabs({ id });
  pane.insertChild(makeLeaf(leafId));
  return pane;
}

function makeSplit(
  id: string,
  direction: SplitDirection,
  dimension: number | null = null,
): WorkspaceSplit {
  return new WorkspaceSplit({ id, direction, dimension });
}

let disposed: WorkspaceItem[] = [];

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const item of disposed) item.dispose();
  disposed = [];
});

describe("owned resize handles", () => {
  it("creates exactly one <hr> per item at construction and preserves it", () => {
    const split = makeSplit("split", "horizontal");
    const pane = makePane("pane");
    disposed.push(split, pane);

    const handle = pane.resizeHandleEl;
    expect(handle.tagName).toBe("HR");
    expect(handle.className).toBe("workspace-leaf-resize-handle tappable");
    expect(handle.parentElement).toBe(pane.containerEl);

    split.insertChild(pane);
    split.insertChild(makePane("pane-b"), 0);
    split.removeChild(pane);
    split.insertChild(pane, 0);

    expect(pane.resizeHandleEl).toBe(handle);
    expect(handle.parentElement).toBe(pane.containerEl);
    expect(pane.containerEl.querySelectorAll(":scope > hr")).toHaveLength(1);
  });

  it("keeps the handle out of the flex flow in DOM order", () => {
    const split = makeSplit("split", "horizontal");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");

    split.insertChild(paneA);
    split.insertChild(paneB);

    expect(Array.from(split.containerEl.children)).toEqual([
      split.resizeHandleEl,
      paneA.containerEl,
      paneB.containerEl,
    ]);
  });
});

describe("dimension geometry", () => {
  it("writes dimension to flexGrow and clears it for null shares", () => {
    const split = makeSplit("split", "vertical");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    split.insertChild(paneA);
    split.insertChild(paneB);

    paneA.dimension = 30;
    paneB.dimension = null;
    split.recomputeChildrenDimensions();
    expect(paneA.containerEl.style.flexGrow).toBe("30");
    expect(paneB.containerEl.style.flexGrow).toBe("70");

    paneA.dimension = null;
    paneB.dimension = null;
    split.recomputeChildrenDimensions();
    expect(paneA.containerEl.style.flexGrow).toBe("");
    expect(paneB.containerEl.style.flexGrow).toBe("");
  });

  it("drags a horizontal pair along X and commits both shares", () => {
    const split = makeSplit("split", "horizontal");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    split.insertChild(paneA);
    split.insertChild(paneB);
    paneA.dimension = 50;
    paneB.dimension = 50;
    split.recomputeChildrenDimensions();
    Object.defineProperty(split.containerEl, "clientWidth", {
      value: 1000,
      configurable: true,
    });

    paneA.resizeHandleEl.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 100, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 300 }));

    expect(paneA.containerEl.style.flexGrow).toBe("70");
    expect(paneB.containerEl.style.flexGrow).toBe("30");

    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(paneA.dimension).toBeCloseTo(70);
    expect(paneB.dimension).toBeCloseTo(30);
    expect(paneA.containerEl.style.flexGrow).toBe("70");
    expect(paneB.containerEl.style.flexGrow).toBe("30");
  });

  it("drags a vertical pair along Y and double-click resets it", () => {
    const split = makeSplit("split", "vertical");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    split.insertChild(paneA);
    split.insertChild(paneB);
    paneA.dimension = 50;
    paneB.dimension = 50;
    split.recomputeChildrenDimensions();
    Object.defineProperty(split.containerEl, "clientHeight", {
      value: 1000,
      configurable: true,
    });

    paneA.resizeHandleEl.dispatchEvent(
      new MouseEvent("pointerdown", { clientY: 100, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientY: 300 }));
    expect(paneA.containerEl.style.flexGrow).toBe("70");
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(paneA.dimension).toBeCloseTo(70);
    expect(paneB.dimension).toBeCloseTo(30);

    paneA.resizeHandleEl.dispatchEvent(
      new MouseEvent("dblclick", { bubbles: true }),
    );
    expect(paneA.dimension).toBeNull();
    expect(paneB.dimension).toBeNull();
    expect(paneA.containerEl.style.flexGrow).toBe("");
    expect(paneB.containerEl.style.flexGrow).toBe("");
  });

  it("clamps a drag so neither neighbour drops below the 200px floor", () => {
    const split = makeSplit("split", "horizontal");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    split.insertChild(paneA);
    split.insertChild(paneB);
    paneA.dimension = 50;
    paneB.dimension = 50;
    split.recomputeChildrenDimensions();
    Object.defineProperty(split.containerEl, "clientWidth", {
      value: 1000,
      configurable: true,
    });

    paneA.resizeHandleEl.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 100, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 2000 }));
    expect(paneA.containerEl.style.flexGrow).toBe("80");
    expect(paneB.containerEl.style.flexGrow).toBe("20");
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(paneA.dimension).toBeCloseTo(80);
    expect(paneB.dimension).toBeCloseTo(20);
  });

  it("keeps the 200px floor absolute inside a small (nested) split", () => {
    const split = makeSplit("split", "horizontal");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    split.insertChild(paneA);
    split.insertChild(paneB);
    paneA.dimension = 50;
    paneB.dimension = 50;
    split.recomputeChildrenDimensions();
    Object.defineProperty(split.containerEl, "clientWidth", {
      value: 600,
      configurable: true,
    });

    paneA.resizeHandleEl.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 100, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 2000 }));
    expect(Number(paneB.containerEl.style.flexGrow)).toBeCloseTo(100 / 3);
    expect(Number(paneA.containerEl.style.flexGrow)).toBeCloseTo(200 / 3);
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
  });

  it("cascades a drag through far siblings once the near pane floors", () => {
    const split = makeSplit("split", "horizontal");
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    const paneC = makePane("pane-c");
    split.insertChild(paneA);
    split.insertChild(paneB);
    split.insertChild(paneC);
    paneA.dimension = 34;
    paneB.dimension = 33;
    paneC.dimension = 33;
    split.recomputeChildrenDimensions();
    Object.defineProperty(split.containerEl, "clientWidth", {
      value: 1000,
      configurable: true,
    });

    paneA.resizeHandleEl.dispatchEvent(
      new MouseEvent("pointerdown", { clientX: 100, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 900 }));
    expect(paneA.containerEl.style.flexGrow).toBe("60");
    expect(paneB.containerEl.style.flexGrow).toBe("20");
    expect(paneC.containerEl.style.flexGrow).toBe("20");
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(paneA.dimension).toBeCloseTo(60);
    expect(paneB.dimension).toBeCloseTo(20);
    expect(paneC.dimension).toBeCloseTo(20);
  });
});

describe("structural pruning", () => {
  it("drops an emptied split from its parent synchronously", () => {
    const root = new WorkspaceRoot("root");
    const split = makeSplit("split", "vertical");
    const pane = makePane("pane");
    disposed.push(root, split, pane);
    split.insertChild(pane);
    root.insertChild(split);

    split.removeChild(pane);

    expect(pane.parent).toBeNull();
    expect(split.children).toHaveLength(0);
    expect(root.children).toHaveLength(0);
  });

  it("unwraps a one-child split and transfers its dimension", () => {
    const root = new WorkspaceRoot("root");
    const split = makeSplit("split", "horizontal", 35);
    const paneA = makePane("pane-a");
    const paneB = makePane("pane-b");
    const outside = makePane("pane-outside");
    disposed.push(root, split, paneA, paneB, outside);
    split.insertChild(paneA);
    split.insertChild(paneB);
    root.insertChild(split);
    root.insertChild(outside);

    split.removeChild(paneB);

    expect(root.children).toEqual([paneA, outside]);
    expect(paneA.parent).toBe(root);
    expect(paneA.dimension).toBe(35);
  });

  it("collapses an emptied sidedock instead of removing its box", () => {
    const dock = new WorkspaceSidedock({
      id: "dock-left",
      side: "left",
      collapsed: false,
    });
    const pane = makePane("pane");
    disposed.push(dock, pane);
    dock.insertChild(pane);

    dock.removeChild(pane);

    expect(dock.collapsed).toBe(true);
    expect(dock.containerEl.classList.contains("mod-collapsed")).toBe(true);
    expect(dock.containerEl.classList.contains("is-sidedock-collapsed")).toBe(
      true,
    );
    expect(dock.containerEl.classList.contains("mod-sidedock")).toBe(true);
  });

  it("serializes a root with one pane as that pane", () => {
    const root = new WorkspaceRoot("root");
    const pane = makePane("pane");
    disposed.push(root, pane);
    root.insertChild(pane);

    expect(root.serialize()).toEqual(pane.serialize());
  });

  it("collapses a sidedock when its inner sash is dragged below 50px", () => {
    const dock = new WorkspaceSidedock({
      id: "dock-left",
      side: "left",
      collapsed: false,
      width: 240,
    });
    disposed.push(dock);
    document.body.append(dock.containerEl);

    dock.resizeHandleEl.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, clientX: 240 }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 30 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 30 }));

    expect(dock.collapsed).toBe(true);
    expect(dock.containerEl.classList.contains("mod-collapsed")).toBe(true);
    dock.containerEl.remove();
  });

  it("distributes remaining percentage share to null siblings alongside explicit dimensions", () => {
    const split = new WorkspaceSplit({ id: "root", direction: "horizontal" });
    const a = makePane("pane-a");
    a.dimension = 30;
    const b = makePane("pane-b");
    disposed.push(split, a, b);
    split.insertChild(a);
    split.insertChild(b);

    expect(a.containerEl.style.flexGrow).toBe("30");
    expect(b.containerEl.style.flexGrow).toBe("70");
  });

  it("keeps the sole tab pane inside WorkspaceRoot when its last leaf is removed", () => {
    const root = new WorkspaceRoot("root");
    const pane = makePane("pane-sole");
    const leaf = new WorkspaceLeaf({ id: "leaf-sole", viewType: "empty" });
    disposed.push(root, pane, leaf);
    pane.insertChild(leaf);
    root.insertChild(pane);

    pane.removeChild(leaf);

    expect(root.children).toEqual([pane]);
    expect(pane.parent).toBe(root);
  });
});
