import { describe, expect, it } from "vitest";
import type { Workspace } from "../core/Workspace";
import {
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

class FakeEl {
  rect: R;
  constructor(rect: R) {
    this.rect = rect;
  }
  getBoundingClientRect(): Record<string, number> {
    const r = this.rect;
    return {
      x: r.x, y: r.y, width: r.width, height: r.height,
      left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height,
    };
  }
}

interface FakeLeaf {
  id: string;
  tabHeaderEl: FakeEl;
  containerEl: FakeEl;
}

interface FakeTabs {
  id: string;
  kind: string;
  stacked: boolean;
  leaves: FakeLeaf[];
  headerEl: FakeEl;
  bodyEl: FakeEl;
  containerEl: FakeEl;
}

interface FakeSidedock {
  id: string;
  kind: string;
  side: "left" | "right";
  collapsed: boolean;
  containerEl: FakeEl;
  resizeHandleEl: FakeEl;
  children: FakeTabs[];
}

function fakeLeaf(id: string, tabRect: R): FakeLeaf {
  return { id, tabHeaderEl: new FakeEl(tabRect), containerEl: new FakeEl(tabRect) };
}

function fakeTabs(
  id: string,
  container: R,
  header: R,
  body: R,
  leaves: FakeLeaf[],
  stacked = false,
): FakeTabs {
  return {
    id,
    kind: "tabs",
    stacked,
    leaves,
    headerEl: new FakeEl(header),
    bodyEl: new FakeEl(body),
    containerEl: new FakeEl(container),
  };
}

interface StandardFake {
  workspace: Workspace;
  paneA: FakeTabs;
  paneB: FakeTabs;
  paneLeft: FakeTabs;
  paneRight: FakeTabs;
  leftDock: FakeSidedock;
  rightDock: FakeSidedock;
}

function makeStandardFake(): StandardFake {
  const paneLeft = fakeTabs(
    "pane-left",
    { x: 48, y: 0, width: 252, height: 800 },
    { x: 48, y: 0, width: 252, height: 36 },
    { x: 48, y: 36, width: 252, height: 764 },
    [fakeLeaf("leaf-l", { x: 52, y: 4, width: 80, height: 28 })],
  );
  const paneA = fakeTabs(
    "pane-main-a",
    { x: 300, y: 0, width: 450, height: 800 },
    { x: 300, y: 0, width: 450, height: 36 },
    { x: 300, y: 36, width: 450, height: 764 },
    [
      fakeLeaf("leaf-a", { x: 304, y: 4, width: 120, height: 28 }),
      fakeLeaf("leaf-b", { x: 428, y: 4, width: 120, height: 28 }),
    ],
  );
  const paneB = fakeTabs(
    "pane-main-b",
    { x: 750, y: 0, width: 450, height: 800 },
    { x: 750, y: 0, width: 450, height: 36 },
    { x: 750, y: 36, width: 450, height: 764 },
    [fakeLeaf("leaf-c", { x: 754, y: 4, width: 120, height: 28 })],
  );
  const paneRight = fakeTabs(
    "pane-right",
    { x: 1200, y: 0, width: 0, height: 800 },
    { x: 1200, y: 0, width: 0, height: 36 },
    { x: 1200, y: 36, width: 0, height: 764 },
    [fakeLeaf("leaf-r", { x: 1200, y: 4, width: 0, height: 28 })],
  );
  const leftDock: FakeSidedock = {
    id: "sidedock-left",
    kind: "sidedock",
    side: "left",
    collapsed: false,
    containerEl: new FakeEl({ x: 48, y: 0, width: 252, height: 800 }),
    resizeHandleEl: new FakeEl({ x: 0, y: 0, width: 0, height: 0 }),
    children: [paneLeft],
  };
  const rightDock: FakeSidedock = {
    id: "sidedock-right",
    kind: "sidedock",
    side: "right",
    collapsed: true,
    containerEl: new FakeEl({ x: 1200, y: 0, width: 0, height: 800 }),
    resizeHandleEl: new FakeEl({ x: 0, y: 0, width: 0, height: 0 }),
    children: [paneRight],
  };
  const workspace = {
    rootSplit: {
      id: "main-split",
      kind: "root",
      containerEl: new FakeEl({ x: 300, y: 0, width: 900, height: 800 }),
      children: [paneA, paneB],
    },
    leftSplit: leftDock,
    rightSplit: rightDock,
    leftRibbon: {
      containerEl: new FakeEl({ x: 0, y: 0, width: 48, height: 800 }),
      leftDockToggleEl: new FakeEl({ x: 4, y: 8, width: 40, height: 36 }),
    },
    rightDockToggleEl: new FakeEl({ x: 1166, y: 0, width: 34, height: 40 }),
    containerEl: new FakeEl({ x: 0, y: 0, width: 1200, height: 800 }),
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
      x: 100, y: 250, width: 300, height: 100,
    });
    expect(splitZoneRects(rect, "left").complementRect).toEqual({
      x: 200, y: 50, width: 200, height: 300,
    });
    expect(splitZoneRects(rect, "right").overlayRect).toEqual({
      x: 300, y: 50, width: 100, height: 300,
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
    expect(computeTabInsertIndex(rects, 90)).toEqual({ index: 0, boundary: 100 });
    expect(computeTabInsertIndex(rects, 160)).toEqual({ index: 1, boundary: 204 });
    expect(computeTabInsertIndex(rects, 400)).toEqual({ index: 2, boundary: 304 });
    expect(computeTabInsertIndex([], 10)).toEqual({ index: 0, boundary: 0 });
  });
});

describe("hitTest over bounding rects", () => {
  it("splits on the top third of a non-stacked tab header", () => {
    const { workspace } = makeStandardFake();
    const target = hitTest(workspace, 400, 4);
    expect(target?.kind).toBe("split");
    expect(target?.direction).toBe("top");
    expect(target?.side).toBe("main");
    expect(target?.tabs?.id).toBe("pane-main-a");
    expect(target?.complementRect?.height).toBeCloseTo(800 - Math.max(800 / 3, 40));
  });

  it("inserts with a centred pill on the bottom two thirds of the header", () => {
    const { workspace } = makeStandardFake();
    const between = hitTest(workspace, { clientX: 426, clientY: 24 });
    expect(between?.kind).toBe("tab");
    expect(between?.direction).toBe("center");
    expect(between?.insertIndex).toBe(1);
    expect(between?.overlayRect).toEqual({ x: 427, y: 6, width: 2, height: 24 });
    expect(hitTest(workspace, 700, 24)?.insertIndex).toBe(2);
    expect(hitTest(workspace, 310, 24)?.insertIndex).toBe(0);
  });

  it("uses outer pane-body wedges and centre append", () => {
    const { workspace } = makeStandardFake();
    const top = hitTest(workspace, 500, 40);
    expect(top?.direction).toBe("top");
    expect(top?.overlayRect.height).toBeCloseTo(Math.max(764 / 3, 40));
    expect(hitTest(workspace, 500, 790)?.direction).toBe("bottom");
    expect(hitTest(workspace, 303, 400)?.direction).toBe("left");
    expect(hitTest(workspace, 747, 400)?.direction).toBe("right");
    const centre = hitTest(workspace, 900, 400);
    expect(centre?.kind).toBe("tab");
    expect(centre?.direction).toBe("center");
    expect(centre?.tabs?.id).toBe("pane-main-b");
    expect(centre?.insertIndex).toBe(1);
    expect(centre?.pill).toBe(false);
    expect(centre?.overlayRect).toEqual({ x: 750, y: 36, width: 450, height: 764 });
  });

  it("applies the 40px wedge floor on a short pane body", () => {
    const fake = makeStandardFake();
    fake.paneB.bodyEl.rect = { x: 750, y: 36, width: 450, height: 90 };
    const target = hitTest(fake.workspace, 900, 36 + 35);
    expect(target?.direction).toBe("top");
    expect(target?.overlayRect.height).toBe(40);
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

  it("returns null outside every pane and ribbon toggle", () => {
    const { workspace } = makeStandardFake();
    expect(hitTest(workspace, 24, 400)).toBeNull();
    expect(hitTest(workspace, 2000, 2000)).toBeNull();
  });

  it("treats a stacked header as centre insertion along the column", () => {
    const stacked = fakeTabs(
      "pane-stack",
      { x: 300, y: 0, width: 530, height: 800 },
      { x: 300, y: 0, width: 80, height: 300 },
      { x: 380, y: 0, width: 450, height: 800 },
      [
        fakeLeaf("leaf-1", { x: 304, y: 4, width: 72, height: 80 }),
        fakeLeaf("leaf-2", { x: 304, y: 88, width: 72, height: 80 }),
        fakeLeaf("leaf-3", { x: 304, y: 172, width: 72, height: 80 }),
      ],
      true,
    );
    const emptyDock = (side: "left" | "right"): FakeSidedock => ({
      id: `sidedock-${side}`,
      kind: "sidedock",
      side,
      collapsed: true,
      containerEl: new FakeEl({ x: 0, y: 0, width: 0, height: 800 }),
      resizeHandleEl: new FakeEl({ x: 0, y: 0, width: 0, height: 0 }),
      children: [],
    });
    const workspace = {
      rootSplit: { id: "pane-stack", kind: "root", containerEl: stacked.containerEl, children: [stacked] },
      leftSplit: emptyDock("left"),
      rightSplit: emptyDock("right"),
      leftRibbon: {
        containerEl: new FakeEl({ x: 0, y: 0, width: 48, height: 800 }),
        leftDockToggleEl: new FakeEl({ x: 4, y: 8, width: 40, height: 36 }),
      },
      rightDockToggleEl: new FakeEl({ x: 1166, y: 0, width: 34, height: 40 }),
      containerEl: new FakeEl({ x: 0, y: 0, width: 1200, height: 800 }),
    } as unknown as Workspace;
    const target = hitTest(workspace, 320, 10);
    expect(target?.kind).toBe("tab");
    expect(target?.direction).toBe("center");
    expect(target?.insertIndex).toBe(0);
    expect(target?.pill).toBe(true);
    expect(target?.overlayRect.width).toBe(68);
    expect(target?.overlayRect.height).toBe(2);
  });
});
