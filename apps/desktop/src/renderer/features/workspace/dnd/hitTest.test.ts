// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Workspace } from "../core/Workspace";
import { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import { WorkspaceRoot } from "../core/WorkspaceSplit";
import { WorkspaceTabs } from "../core/WorkspaceTabs";
import {
  HEADER_REORDER_HYSTERESIS_PX,
  SAME_PANE_REORDER_EXIT_PX,
  computeTabInsertIndex,
  edgeWedgeSize,
  hitTest,
  splitZoneRects,
} from "./hitTest";

interface R {
  x: number;
  y: number;
  width: number;
  height: number;
}

function stubRect(el: Element, rect: R): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () =>
      ({
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        left: rect.x,
        top: rect.y,
        right: rect.x + rect.width,
        bottom: rect.y + rect.height,
        toJSON: () => ({}),
      }) as unknown as DOMRect,
  });
}

interface PaneRects {
  container: R;
  header: R;
  inner: R;
  body: R;
  tabs: Record<string, R>;
}

function makeTabs(
  id: string,
  rects: PaneRects,
  leafIds: string[],
  stacked = false,
): WorkspaceTabs {
  const tabs = new WorkspaceTabs({ id, stacked });
  for (const leafId of leafIds) {
    tabs.insertChild(new WorkspaceLeaf({ id: leafId, viewType: "markdown" }));
  }
  stubRect(tabs.containerEl, rects.container);
  stubRect(tabs.headerEl, rects.header);
  stubRect(tabs.innerEl, rects.inner);
  stubRect(tabs.bodyEl, rects.body);
  for (const leaf of tabs.leaves) {
    const rect = rects.tabs[leaf.id];
    if (rect) stubRect(leaf.tabHeaderEl, rect);
  }
  return tabs;
}

function makeToggle(
  side: "left" | "right",
  rect: R,
  classOnly = false,
): HTMLButtonElement {
  const el = document.createElement("button");
  el.type = "button";
  if (classOnly) {
    el.className = "sidebar-toggle-button";
    el.dataset.side = side;
  } else {
    el.className = "sidebar-toggle-button";
    el.dataset.workspaceControl = `dock-${side}`;
  }
  stubRect(el, rect);
  return el;
}

interface StandardFake {
  workspace: Workspace;
  paneA: WorkspaceTabs;
  paneB: WorkspaceTabs;
  paneLeft: WorkspaceTabs;
  paneRight: WorkspaceTabs;
  leftDock: WorkspaceSidedock;
  rightDock: WorkspaceSidedock;
}

function makeStandardFake(toggleMode: "typed" | "dom" = "typed"): StandardFake {
  const paneLeft = makeTabs(
    "pane-left",
    {
      container: { x: 48, y: 0, width: 252, height: 800 },
      header: { x: 48, y: 0, width: 252, height: 36 },
      inner: { x: 48, y: 0, width: 252, height: 36 },
      body: { x: 48, y: 36, width: 252, height: 764 },
      tabs: { "leaf-l": { x: 52, y: 4, width: 80, height: 28 } },
    },
    ["leaf-l"],
  );
  const paneA = makeTabs(
    "pane-main-a",
    {
      container: { x: 300, y: 0, width: 450, height: 800 },
      header: { x: 300, y: 0, width: 450, height: 36 },
      // Inner strip ends before the header does: pill clamping proves the
      // normal-mode track is `.workspace-tab-header-container-inner`.
      inner: { x: 300, y: 0, width: 200, height: 36 },
      body: { x: 300, y: 36, width: 450, height: 764 },
      tabs: {
        "leaf-a": { x: 304, y: 4, width: 120, height: 28 },
        "leaf-b": { x: 428, y: 4, width: 120, height: 28 },
      },
    },
    ["leaf-a", "leaf-b"],
  );
  const paneB = makeTabs(
    "pane-main-b",
    {
      container: { x: 750, y: 0, width: 450, height: 800 },
      header: { x: 750, y: 0, width: 450, height: 36 },
      inner: { x: 750, y: 0, width: 450, height: 36 },
      body: { x: 750, y: 36, width: 450, height: 764 },
      tabs: { "leaf-c": { x: 754, y: 4, width: 120, height: 28 } },
    },
    ["leaf-c"],
  );
  const paneRight = makeTabs(
    "pane-right",
    {
      container: { x: 1200, y: 0, width: 0, height: 800 },
      header: { x: 1200, y: 0, width: 0, height: 36 },
      inner: { x: 1200, y: 0, width: 0, height: 36 },
      body: { x: 1200, y: 36, width: 0, height: 764 },
      tabs: { "leaf-r": { x: 1200, y: 4, width: 0, height: 28 } },
    },
    ["leaf-r"],
  );
  const leftDock = new WorkspaceSidedock({
    id: "sidedock-left",
    side: "left",
    collapsed: false,
  });
  leftDock.insertChild(paneLeft);
  stubRect(leftDock.containerEl, { x: 48, y: 0, width: 252, height: 800 });
  const rightDock = new WorkspaceSidedock({
    id: "sidedock-right",
    side: "right",
    collapsed: true,
  });
  rightDock.insertChild(paneRight);
  stubRect(rightDock.containerEl, { x: 1200, y: 0, width: 0, height: 800 });
  const rootSplit = new WorkspaceRoot("main-split");
  rootSplit.insertChild(paneA);
  rootSplit.insertChild(paneB);
  const containerEl = document.createElement("div");
  containerEl.className = "workspace-layout";
  containerEl.append(
    leftDock.containerEl,
    rootSplit.containerEl,
    rightDock.containerEl,
  );
  const leftToggle = makeToggle("left", { x: 4, y: 8, width: 40, height: 36 });
  const rightToggle = makeToggle("right", {
    x: 1166,
    y: 0,
    width: 34,
    height: 40,
  });
  const zero = { x: 0, y: 0, width: 0, height: 0 };
  const typedLeft =
    toggleMode === "dom" ? makeToggle("left", zero) : leftToggle;
  const typedRight =
    toggleMode === "dom" ? makeToggle("right", zero) : rightToggle;
  if (toggleMode === "dom") containerEl.append(leftToggle, rightToggle);
  const workspace = {
    rootSplit,
    leftSplit: leftDock,
    rightSplit: rightDock,
    leftRibbon: {
      containerEl: document.createElement("div"),
      leftDockToggleEl: typedLeft,
    },
    rightDockToggleEl: typedRight,
    containerEl,
  } as unknown as Workspace;
  return { workspace, paneA, paneB, paneLeft, paneRight, leftDock, rightDock };
}

describe("pure geometry helpers", () => {
  it("sizes edge wedges at a third of the pane with a 40px floor", () => {
    expect(edgeWedgeSize(300)).toBe(100);
    expect(edgeWedgeSize(90)).toBe(40);
    expect(edgeWedgeSize(0)).toBe(0);
  });

  it("computes overlay and complement rects for each split edge", () => {
    const rect = { x: 100, y: 50, width: 300, height: 300 };
    expect(splitZoneRects(rect, "top")).toEqual({
      overlayRect: { x: 100, y: 50, width: 300, height: 100 },
      complementRect: { x: 100, y: 150, width: 300, height: 200 },
    });
    expect(splitZoneRects(rect, "bottom").overlayRect).toEqual({
      x: 100,
      y: 250,
      width: 300,
      height: 100,
    });
    expect(splitZoneRects(rect, "left").complementRect).toEqual({
      x: 200,
      y: 50,
      width: 200,
      height: 300,
    });
    expect(splitZoneRects(rect, "right").overlayRect).toEqual({
      x: 300,
      y: 50,
      width: 100,
      height: 300,
    });
    const small = splitZoneRects({ x: 0, y: 0, width: 200, height: 90 }, "top");
    expect(small.overlayRect.height).toBe(40);
    expect(small.complementRect.height).toBe(50);
  });

  it("finds tab insertion slots by midpoint crossings", () => {
    const rects = [
      { x: 100, y: 0, width: 100, height: 20 },
      { x: 204, y: 0, width: 100, height: 20 },
    ];
    expect(computeTabInsertIndex(rects, 90)).toEqual({
      index: 0,
      boundary: 100,
    });
    expect(computeTabInsertIndex(rects, 160)).toEqual({
      index: 1,
      boundary: 204,
    });
    expect(computeTabInsertIndex(rects, 400)).toEqual({
      index: 2,
      boundary: 304,
    });
    expect(computeTabInsertIndex([], 10)).toEqual({ index: 0, boundary: 0 });
  });
});

describe("hitTest over bounding rects", () => {
  it("keeps the full non-stacked tab header in tab-reorder mode (including the top third)", () => {
    const { workspace } = makeStandardFake();
    const target = hitTest(workspace, 400, 4);
    expect(target?.kind).toBe("tab");
    expect(target?.direction).toBe("center");
    expect(target?.pill).toBe(true);
    expect(target?.tabs?.id).toBe("pane-main-a");
  });

  it("holds tab-reorder hysteresis slightly below the header before entering a top split", () => {
    const { workspace, paneA } = makeStandardFake();
    const headerTarget = hitTest(workspace, 426, 20);
    expect(headerTarget?.kind).toBe("tab");
    expect(headerTarget?.pill).toBe(true);

    const insideBuffer = hitTest(workspace, 426, 36 + HEADER_REORDER_HYSTERESIS_PX - 1, {
      previousTarget: headerTarget,
    });
    expect(insideBuffer?.kind).toBe("tab");
    expect(insideBuffer?.pill).toBe(true);
    expect(insideBuffer?.tabs).toBe(paneA);

    const pastBuffer = hitTest(workspace, 426, 36 + HEADER_REORDER_HYSTERESIS_PX, {
      previousTarget: headerTarget,
    });
    expect(pastBuffer?.kind).toBe("split");
    expect(pastBuffer?.direction).toBe("top");
  });

  it("keeps same-pane tab drags in reorder mode across the view-header band", () => {
    const { workspace, paneA } = makeStandardFake();
    const leafA = paneA.leaves[0]!;
    const stillReordering = hitTest(workspace, 426, 36 + SAME_PANE_REORDER_EXIT_PX - 1, {
      sourceLeaf: leafA,
    });
    expect(stillReordering?.kind).toBe("tab");
    expect(stillReordering?.pill).toBe(true);
    expect(stillReordering?.tabs).toBe(paneA);

    const intoBodyTopSplit = hitTest(workspace, 426, 36 + SAME_PANE_REORDER_EXIT_PX, {
      sourceLeaf: leafA,
    });
    expect(intoBodyTopSplit?.kind).toBe("split");
    expect(intoBodyTopSplit?.direction).toBe("top");
  });

  it("suppresses edge self-splits when dragging the sole leaf of a pane", () => {
    const { workspace, paneB } = makeStandardFake();
    const soleLeaf = paneB.leaves[0]!;
    const target = hitTest(workspace, 900, 40, { sourceLeaf: soleLeaf });
    expect(target?.kind).toBe("tab");
    expect(target?.direction).toBe("center");
    expect(target?.tabs).toBe(paneB);
  });

  it("inserts with a centred pill on the bottom two thirds of the header", () => {
    const { workspace } = makeStandardFake();
    const between = hitTest(workspace, { clientX: 426, clientY: 24 });
    expect(between?.kind).toBe("tab");
    expect(between?.direction).toBe("center");
    expect(between?.insertIndex).toBe(1);
    expect(between?.overlayRect).toEqual({
      x: 427,
      y: 6,
      width: 2,
      height: 24,
    });
    expect(hitTest(workspace, 310, 24)?.insertIndex).toBe(0);
  });

  it("measures normal tab midpoints inside the header inner strip", () => {
    const { workspace } = makeStandardFake();
    const pastTabs = hitTest(workspace, 700, 24);
    expect(pastTabs?.insertIndex).toBe(2);
    // Inner strip right edge is x=500, so the pill clamps to 498, not the
    // header-container edge a header-wide track would produce.
    expect(pastTabs?.overlayRect.x).toBe(498);
  });

  it("uses outer pane-body wedges and centre append", () => {
    const { workspace } = makeStandardFake();
    const top = hitTest(workspace, 500, 40);
    expect(top?.direction).toBe("top");
    expect(top?.overlayRect.y).toBe(0);
    expect(top?.overlayRect.height).toBeCloseTo(Math.max(800 / 3, 40));
    expect(hitTest(workspace, 500, 790)?.direction).toBe("bottom");
    expect(hitTest(workspace, 303, 400)?.direction).toBe("left");
    expect(hitTest(workspace, 747, 400)?.direction).toBe("right");
    const centre = hitTest(workspace, 900, 400);
    expect(centre?.kind).toBe("tab");
    expect(centre?.direction).toBe("center");
    expect(centre?.tabs?.id).toBe("pane-main-b");
    expect(centre?.insertIndex).toBe(1);
    expect(centre?.pill).toBe(false);
    expect(centre?.overlayRect).toEqual({
      x: 750,
      y: 36,
      width: 450,
      height: 764,
    });
  });

  it("applies the 40px wedge floor on a short pane", () => {
    const fake = makeStandardFake();
    stubRect(fake.paneB.containerEl, { x: 750, y: 0, width: 450, height: 120 });
    stubRect(fake.paneB.bodyEl, { x: 750, y: 36, width: 450, height: 84 });
    const target = hitTest(fake.workspace, 900, 36 + 35);
    expect(target?.direction).toBe("top");
    expect(target?.overlayRect.height).toBe(40);
  });

  it("splits the full container rect (including header) on body edge hits", () => {
    const { workspace } = makeStandardFake();
    const rightSplit = hitTest(workspace, 730, 400);
    expect(rightSplit?.kind).toBe("split");
    expect(rightSplit?.direction).toBe("right");
    expect(rightSplit?.overlayRect.y).toBe(0);
    expect(rightSplit?.overlayRect.height).toBe(800);
    expect(rightSplit?.complementRect?.y).toBe(0);
    expect(rightSplit?.complementRect?.height).toBe(800);

    const dockTopSplit = hitTest(workspace, 150, 45);
    expect(dockTopSplit?.kind).toBe("split");
    expect(dockTopSplit?.direction).toBe("top");
    expect(dockTopSplit?.overlayRect.y).toBe(0);
    expect(dockTopSplit?.complementRect?.y).toBe(
      dockTopSplit?.overlayRect.height,
    );
  });

  it("rejects left and right splits inside a sidedock", () => {
    const { workspace } = makeStandardFake();
    const leftEdge = hitTest(workspace, 50, 400);
    expect(leftEdge?.direction).toBe("center");
    expect(leftEdge?.kind).toBe("tab");
    expect(leftEdge?.side).toBe("left");
    expect(hitTest(workspace, 297, 400)?.direction).toBe("center");
    const topEdge = hitTest(workspace, 150, 40);
    expect(topEdge?.direction).toBe("top");
    expect(topEdge?.kind).toBe("split");
    expect(hitTest(workspace, 150, 790)?.direction).toBe("bottom");
    const headerCentre = hitTest(workspace, 140, 24);
    expect(headerCentre?.direction).toBe("center");
    expect(headerCentre?.insertIndex).toBe(1);
    expect(headerCentre?.overlayRect.x).toBe(131);
    expect(hitTest(workspace, 100, 4)?.direction).toBe("center");
  });

  it("targets collapsed dock toggles and collapsed dock edges", () => {
    const fake = makeStandardFake();
    const rightToggle = hitTest(fake.workspace, 1180, 20);
    expect(rightToggle?.kind).toBe("dock");
    expect(rightToggle?.side).toBe("right");
    expect(rightToggle?.direction).toBe("center");
    const rightEdge = hitTest(fake.workspace, 1198, 400);
    expect(rightEdge?.kind).toBe("dock");
    expect(rightEdge?.side).toBe("right");

    fake.leftDock.collapsed = true;
    const leftToggle = hitTest(fake.workspace, 24, 26);
    expect(leftToggle?.kind).toBe("dock");
    expect(leftToggle?.side).toBe("left");
  });

  it("finds collapsed toggles in the DOM by control attribute and class", () => {
    const fake = makeStandardFake("dom");
    expect(hitTest(fake.workspace, 1180, 20)?.side).toBe("right");
    expect(hitTest(fake.workspace, 1180, 20)?.kind).toBe("dock");
    fake.leftDock.collapsed = true;
    expect(hitTest(fake.workspace, 24, 26)?.side).toBe("left");
    const classOnly = makeToggle(
      "right",
      { x: 1100, y: 100, width: 34, height: 40 },
      true,
    );
    fake.workspace.containerEl.append(classOnly);
    const viaClass = hitTest(fake.workspace, 1110, 120);
    expect(viaClass?.kind).toBe("dock");
    expect(viaClass?.side).toBe("right");
  });

  it("returns null outside every pane and ribbon toggle", () => {
    const { workspace } = makeStandardFake();
    expect(hitTest(workspace, 24, 400)).toBeNull();
    expect(hitTest(workspace, 2000, 2000)).toBeNull();
  });

  it("measures stacked insertion along the spines in the tab container", () => {
    const stacked = makeTabs(
      "pane-stack",
      {
        container: { x: 300, y: 0, width: 530, height: 800 },
        header: { x: 300, y: 0, width: 530, height: 36 },
        inner: { x: 300, y: 0, width: 530, height: 36 },
        body: { x: 300, y: 36, width: 530, height: 764 },
        tabs: {
          "leaf-1": { x: 304, y: 40, width: 40, height: 756 },
          "leaf-2": { x: 348, y: 40, width: 40, height: 756 },
          "leaf-3": { x: 392, y: 40, width: 40, height: 756 },
        },
      },
      ["leaf-1", "leaf-2", "leaf-3"],
      true,
    );
    const leftDock = new WorkspaceSidedock({
      id: "sidedock-left",
      side: "left",
      collapsed: true,
    });
    const rightDock = new WorkspaceSidedock({
      id: "sidedock-right",
      side: "right",
      collapsed: true,
    });
    const rootSplit = new WorkspaceRoot("main-split");
    rootSplit.insertChild(stacked);
    const containerEl = document.createElement("div");
    containerEl.className = "workspace-layout";
    containerEl.append(
      leftDock.containerEl,
      rootSplit.containerEl,
      rightDock.containerEl,
    );
    const zero = { x: 0, y: 0, width: 0, height: 0 };
    const workspace = {
      rootSplit,
      leftSplit: leftDock,
      rightSplit: rightDock,
      leftRibbon: {
        containerEl: document.createElement("div"),
        leftDockToggleEl: makeToggle("left", zero),
      },
      rightDockToggleEl: makeToggle("right", zero),
      containerEl,
    } as unknown as Workspace;

    const first = hitTest(workspace, 320, 400);
    expect(first?.kind).toBe("tab");
    expect(first?.direction).toBe("center");
    expect(first?.insertIndex).toBe(0);
    expect(first?.pill).toBe(true);
    expect(first?.overlayRect).toEqual({
      x: 303,
      y: 42,
      width: 2,
      height: 752,
    });

    const second = hitTest(workspace, 360, 400);
    expect(second?.insertIndex).toBe(1);
    expect(second?.overlayRect.x).toBe(347);

    // Past the spine track the pane body keeps its centre-append meaning.
    const pastSpines = hitTest(workspace, 600, 400);
    expect(pastSpines?.kind).toBe("tab");
    expect(pastSpines?.pill).toBe(false);
    expect(pastSpines?.insertIndex).toBe(3);

    const header = hitTest(workspace, 320, 18);
    expect(header?.kind).toBe("tab");
    expect(header?.insertIndex).toBe(0);
    expect(header?.overlayRect).toEqual({ x: 303, y: 6, width: 2, height: 24 });
  });
});
