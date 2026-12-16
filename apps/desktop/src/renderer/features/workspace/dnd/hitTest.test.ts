// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { Workspace } from "../core/Workspace";
import { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import { WorkspaceSidedock } from "../core/WorkspaceSidedock";
import { WorkspaceRoot } from "../core/WorkspaceSplit";
import { WorkspaceTabs } from "../core/WorkspaceTabs";
import { captureHitTestSnapshot, computeTabInsertIndex, edgeWedgeSize, hitTest, splitZoneRects } from "./hitTest";
import { resolveDropDirection } from "./hitTestGeometry";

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

function makeStandardFake(): StandardFake {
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
  const typedLeft = leftToggle;
  const typedRight = rightToggle;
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

  it("resolves centre when no edge is within a strict third", () => {
    const rect = { x: 0, y: 0, width: 300, height: 300 };
    expect(resolveDropDirection(rect, 150, 150)).toBe("center");
    expect(resolveDropDirection(rect, 100, 150)).toBe("center");
    expect(resolveDropDirection(rect, 99, 150)).toBe("center");
    expect(resolveDropDirection(rect, 98, 150)).toBe("left");
  });

  it("picks the smallest normalised distance, not the smallest pixels", () => {
    const rect = { x: 0, y: 0, width: 1000, height: 800 };
    // 200px from each edge: left fraction 0.20 beats top fraction 0.25.
    expect(
      resolveDropDirection(rect, 200, 200, { inHeader: false, headerHeight: 36 }),
    ).toBe("left");
  });

  it("lets the top fraction bar side edges in the corner", () => {
    const rect = { x: 300, y: 0, width: 450, height: 800 };
    // Top fraction 0.20 sets the bar; left fraction 0.25 cannot beat it.
    expect(
      resolveDropDirection(rect, 413, 160, { inHeader: false, headerHeight: 36 }),
    ).toBe("center");
  });

  it("locks the header except its top sliver, which splits above", () => {
    const rect = { x: 300, y: 0, width: 450, height: 800 };
    const opts = { inHeader: true, headerHeight: 36 };
    expect(resolveDropDirection(rect, 310, 20, opts)).toBe("center");
    expect(resolveDropDirection(rect, 310, 12, opts)).toBe("top");
    expect(resolveDropDirection(rect, 310, 4, opts)).toBe("top");
  });

  it("never lets excluded or stacked off-header side edges win", () => {
    const dock = { x: 48, y: 0, width: 252, height: 800 };
    expect(
      resolveDropDirection(dock, 50, 400, { excluded: ["left", "right"] }),
    ).toBe("center");
    const stackedRect = { x: 300, y: 0, width: 530, height: 800 };
    expect(
      resolveDropDirection(stackedRect, 310, 400, {
        stacked: true,
        inHeader: false,
        headerHeight: 36,
      }),
    ).toBe("center");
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
  it("splits above the pane from the top sliver of the tab header", () => {
    const { workspace } = makeStandardFake();
    const sliver = hitTest(workspace, 400, 4);
    expect(sliver?.kind).toBe("split");
    expect(sliver?.direction).toBe("top");
    expect(sliver?.tabs?.id).toBe("pane-main-a");
    const lower = hitTest(workspace, 400, 24);
    expect(lower?.kind).toBe("tab");
    expect(lower?.pill).toBe(true);
  });

  it("keeps tab insertion from the header through the upper body", () => {
    const { workspace, paneA } = makeStandardFake();
    const headerTarget = hitTest(workspace, 426, 20);
    expect(headerTarget?.kind).toBe("tab");
    expect(headerTarget?.pill).toBe(true);

    const upperBody = hitTest(workspace, 426, 45);
    expect(upperBody?.kind).toBe("tab");
    expect(upperBody?.pill).toBe(true);
    expect(upperBody?.tabs).toBe(paneA);

    const deepBody = hitTest(workspace, 525, 400);
    expect(deepBody?.kind).toBe("tab");
    expect(deepBody?.direction).toBe("center");
    expect(deepBody?.pill).toBe(true);
  });

  it("keeps same-pane drags in tab mode through the view-header band and body centre", () => {
    const { workspace, paneA } = makeStandardFake();
    const leafA = paneA.leaves[0]!;
    const band = hitTest(workspace, 525, 83, { sourceLeaf: leafA });
    expect(band?.kind).toBe("tab");
    expect(band?.pill).toBe(true);
    expect(band?.tabs).toBe(paneA);

    const bodyCentre = hitTest(workspace, 525, 400, { sourceLeaf: leafA });
    expect(bodyCentre?.kind).toBe("tab");
    expect(bodyCentre?.pill).toBe(true);
    expect(bodyCentre?.tabs).toBe(paneA);
  });

  it("hides every target over the sole leaf's own pane", () => {
    const { workspace, paneB } = makeStandardFake();
    const soleLeaf = paneB.leaves[0]!;
    expect(hitTest(workspace, 900, 40, { sourceLeaf: soleLeaf })).toBeNull();
    const other = hitTest(workspace, 900, 40);
    expect(other?.kind).toBe("tab");
    expect(other?.direction).toBe("center");
    expect(other?.pill).toBe(true);
    expect(other?.tabs).toBe(paneB);
  });

  it("still previews an edge split over the sole leaf's own pane", () => {
    const { workspace, paneB } = makeStandardFake();
    const soleLeaf = paneB.leaves[0]!;
    expect(hitTest(workspace, 900, 790, { sourceLeaf: soleLeaf })?.direction).toBe("bottom");
    expect(hitTest(workspace, 900, 5, { sourceLeaf: soleLeaf })?.direction).toBe("top");
    expect(hitTest(workspace, 1180, 400, { sourceLeaf: soleLeaf })?.direction).toBe("right");
    expect(hitTest(workspace, 770, 400, { sourceLeaf: soleLeaf })?.direction).toBe("left");
  });

  it("hides the sole leaf's own stacked spine", () => {
    const stacked = makeTabs(
      "pane-stack-sole",
      {
        container: { x: 300, y: 0, width: 530, height: 800 },
        header: { x: 300, y: 0, width: 530, height: 36 },
        inner: { x: 300, y: 0, width: 530, height: 36 },
        body: { x: 300, y: 36, width: 530, height: 764 },
        tabs: { "leaf-only": { x: 304, y: 40, width: 40, height: 756 } },
      },
      ["leaf-only"],
      true,
    );
    const rootSplit = new WorkspaceRoot("main-split-sole");
    rootSplit.insertChild(stacked);
    const dock = (id: string, side: "left" | "right") =>
      new WorkspaceSidedock({ id, side, collapsed: true });
    const workspace = {
      rootSplit,
      leftSplit: dock("sd-l", "left"),
      rightSplit: dock("sd-r", "right"),
      containerEl: document.createElement("div"),
    } as unknown as Workspace;
    const only = stacked.leaves[0]!;
    expect(hitTest(workspace, 320, 400, { sourceLeaf: only })).toBeNull();
    expect(hitTest(workspace, 320, 400)?.kind).toBe("tab");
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

  it("uses normalised container edges and a header pill at centre", () => {
    const { workspace } = makeStandardFake();
    const sliver = hitTest(workspace, 500, 4);
    expect(sliver?.direction).toBe("top");
    expect(sliver?.overlayRect.y).toBe(0);
    expect(sliver?.overlayRect.height).toBeCloseTo(Math.max(800 / 3, 40));
    expect(hitTest(workspace, 500, 790)?.direction).toBe("bottom");
    expect(hitTest(workspace, 303, 400)?.direction).toBe("left");
    expect(hitTest(workspace, 747, 400)?.direction).toBe("right");
    // Body top-left corner: left fraction beats the top-fraction bar.
    expect(hitTest(workspace, 303, 40)?.direction).toBe("left");
    const upperBody = hitTest(workspace, 500, 40);
    expect(upperBody?.kind).toBe("tab");
    expect(upperBody?.pill).toBe(true);
    const centre = hitTest(workspace, 900, 400);
    expect(centre?.kind).toBe("tab");
    expect(centre?.direction).toBe("center");
    expect(centre?.tabs?.id).toBe("pane-main-b");
    expect(centre?.insertIndex).toBe(1);
    expect(centre?.pill).toBe(true);
    expect(centre?.overlayRect).toEqual({
      x: 873,
      y: 6,
      width: 2,
      height: 24,
    });
  });

  it("applies the strict third threshold without a wedge floor on a short pane", () => {
    const fake = makeStandardFake();
    stubRect(fake.paneB.containerEl, { x: 750, y: 0, width: 450, height: 120 });
    stubRect(fake.paneB.bodyEl, { x: 750, y: 36, width: 450, height: 84 });
    const target = hitTest(fake.workspace, 900, 71);
    expect(target?.direction).toBe("center");
    expect(target?.pill).toBe(true);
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

    const dockTopSplit = hitTest(workspace, 150, 4);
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
    const upperBody = hitTest(workspace, 150, 40);
    expect(upperBody?.direction).toBe("center");
    expect(upperBody?.kind).toBe("tab");
    const sliver = hitTest(workspace, 150, 4);
    expect(sliver?.direction).toBe("top");
    expect(sliver?.kind).toBe("split");
    expect(hitTest(workspace, 150, 790)?.direction).toBe("bottom");
    const headerCentre = hitTest(workspace, 140, 24);
    expect(headerCentre?.direction).toBe("center");
    expect(headerCentre?.insertIndex).toBe(1);
    expect(headerCentre?.overlayRect.x).toBe(131);
    expect(hitTest(workspace, 100, 4)?.direction).toBe("top");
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

  it("uses only the typed toggle elements, never a per-move DOM search", () => {
    const fake = makeStandardFake();
    expect(hitTest(fake.workspace, 1180, 20)?.side).toBe("right");
    expect(hitTest(fake.workspace, 1180, 20)?.kind).toBe("dock");
    fake.leftDock.collapsed = true;
    expect(hitTest(fake.workspace, 24, 26)?.side).toBe("left");
    // A toggle-looking element that is not the typed reference is ignored
    // (the typed-only path runs no per-move DOM query for controls).
    const stray = makeToggle("right", { x: 1100, y: 100, width: 34, height: 40 }, true);
    fake.workspace.containerEl.append(stray);
    const overStray = hitTest(fake.workspace, 1110, 120);
    expect(overStray?.kind).not.toBe("dock");
    expect(overStray?.tabs?.id).toBe("pane-main-b");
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

    // Past the spine track the stacked centre keeps the stacked pill axis.
    const pastSpines = hitTest(workspace, 600, 400);
    expect(pastSpines?.kind).toBe("tab");
    expect(pastSpines?.pill).toBe(true);
    expect(pastSpines?.insertIndex).toBe(3);
    expect(pastSpines?.overlayRect.x).toBe(431);

    // Stacked targets reset the top bar, so the header's left edge splits.
    const headerLeft = hitTest(workspace, 320, 18);
    expect(headerLeft?.kind).toBe("split");
    expect(headerLeft?.direction).toBe("left");
    const header = hitTest(workspace, 600, 18);
    expect(header?.kind).toBe("tab");
    expect(header?.insertIndex).toBe(3);
    expect(header?.overlayRect).toEqual({ x: 431, y: 6, width: 2, height: 24 });
  });
});

function countRectReads(el: Element): { calls: () => number } {
  const original = el.getBoundingClientRect.bind(el);
  let calls = 0;
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => {
      calls += 1;
      return original();
    },
  });
  return { calls: () => calls };
}

describe("hitTest snapshot (ADR-0140 decision 23)", () => {
  it("serves cached rects with zero layout reads and zero DOM queries", () => {
    const fake = makeStandardFake();
    const snapshot = captureHitTestSnapshot(fake.workspace);
    const before = hitTest(fake.workspace, 900, 400, { snapshot });
    expect(before?.tabs?.id).toBe("pane-main-b");

    const counters = [
      countRectReads(fake.paneB.containerEl),
      countRectReads(fake.paneB.headerEl),
      countRectReads(fake.paneB.bodyEl),
      countRectReads(fake.paneB.innerEl),
      countRectReads(fake.paneB.leaves[0]!.tabHeaderEl),
      countRectReads(fake.leftDock.containerEl),
      countRectReads(fake.rightDock.containerEl),
    ];
    const querySpy = vi.spyOn(fake.workspace.containerEl, "querySelectorAll");

    for (const [x, y] of [[900, 400], [500, 790], [1180, 20], [140, 24], [24, 400]] as const) {
      hitTest(fake.workspace, x, y, { snapshot });
    }
    expect(counters.every((counter) => counter.calls() === 0)).toBe(true);
    expect(querySpy).not.toHaveBeenCalled();
    querySpy.mockRestore();

    // Live rects move away; the snapshot still resolves the old layout,
    // including the collapsed right-dock toggle target.
    stubRect(fake.paneB.containerEl, { x: 0, y: 0, width: 10, height: 10 });
    const after = hitTest(fake.workspace, 900, 400, { snapshot });
    expect(after?.kind).toBe(before?.kind);
    expect(after?.tabs?.id).toBe("pane-main-b");
    expect(after?.overlayRect).toEqual(before?.overlayRect);
    expect(hitTest(fake.workspace, 1180, 20, { snapshot })?.kind).toBe("dock");
    expect(hitTest(fake.workspace, 900, 400)?.tabs?.id).not.toBe("pane-main-b");
  });

  it("reads header, body and tab rects only for the pane under the pointer", () => {
    const fake = makeStandardFake();
    const header = countRectReads(fake.paneB.headerEl);
    const body = countRectReads(fake.paneB.bodyEl);
    const inner = countRectReads(fake.paneB.innerEl);
    const tab = countRectReads(fake.paneB.leaves[0]!.tabHeaderEl);

    // Pointer over pane-main-a: pane-main-b pays containment only.
    expect(hitTest(fake.workspace, 400, 400)?.tabs?.id).toBe("pane-main-a");
    expect([header.calls(), body.calls(), inner.calls(), tab.calls()]).toEqual([0, 0, 0, 0]);

    // Pointer over pane-main-b: its rects are read for the tab target.
    expect(hitTest(fake.workspace, 900, 400)?.tabs?.id).toBe("pane-main-b");
    expect(header.calls()).toBeGreaterThan(0);
    expect(body.calls()).toBeGreaterThan(0);
    expect(inner.calls()).toBeGreaterThan(0);
    expect(tab.calls()).toBeGreaterThan(0);
  });
});
