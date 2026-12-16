import { act, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "../core/Workspace";
import type { WorkspaceLeaf } from "../core/WorkspaceLeaf";
import type { WorkspaceTabs } from "../core/WorkspaceTabs";
import type { WorkspaceSplit } from "../core/WorkspaceSplit";
import { LeafPortalHost } from "../portal/LeafPortalHost";
import { WorkspacePersistenceController } from "../persistence/PersistenceController";
import type { WorkspaceSnapshotV4 } from "../persistence/schema";
import { DragController } from "./DragController";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

interface ProbeStats {
  mounts: Map<string, number>;
  unmounts: Map<string, number>;
}

interface Harness {
  workspace: Workspace;
  persistence: WorkspacePersistenceController;
  controller: DragController;
  stats: ProbeStats;
  root: Root;
  host: HTMLDivElement;
  portalHostEl: HTMLDivElement;
}

let harness: Harness | null = null;

function mdLeaf(id: string, path: string, pinned = false) {
  return {
    id,
    type: "leaf" as const,
    ...(pinned ? { pinned: true } : {}),
    state: { type: "markdown", state: { path } },
  };
}

function snapshot(): WorkspaceSnapshotV4 {
  return {
    version: 4,
    main: {
      id: "main-split",
      type: "split",
      direction: "horizontal",
      children: [
        {
          id: "pane-main-a",
          type: "tabs",
          currentTab: 0,
          children: [mdLeaf("leaf-a", "a.md"), mdLeaf("leaf-b", "b.md", true)],
        },
        {
          id: "pane-main-b",
          type: "tabs",
          currentTab: 0,
          children: [mdLeaf("leaf-c", "c.md")],
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 252,
      children: [
        {
          id: "pane-left",
          type: "tabs",
          currentTab: 0,
          children: [
            { id: "leaf-l", type: "leaf" as const, state: { type: "file-explorer", state: {} } },
          ],
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 252,
      children: [
        {
          id: "pane-right",
          type: "tabs",
          currentTab: 0,
          children: [
            { id: "leaf-r", type: "leaf" as const, state: { type: "calendar", state: {} } },
          ],
        },
      ],
    },
    active: "leaf-a",
  };
}

async function makeHarness(): Promise<Harness> {
  const stats: ProbeStats = { mounts: new Map(), unmounts: new Map() };
  function ProbeView({ leaf }: { leaf: WorkspaceLeaf }) {
    useEffect(() => {
      stats.mounts.set(leaf.id, (stats.mounts.get(leaf.id) ?? 0) + 1);
      return () => {
        stats.unmounts.set(leaf.id, (stats.unmounts.get(leaf.id) ?? 0) + 1);
      };
    }, [leaf.id]);
    const content: ReactNode = (
      <div className="probe-view" data-probe={leaf.id}>
        <div className="probe-scroll">
          <p>{leaf.getTitle()}</p>
        </div>
      </div>
    );
    return content;
  }
  let workspace!: Workspace;
  const persistence = new WorkspacePersistenceController({
    capture: () => workspace.serialize(),
    write: vi.fn(() => undefined),
  });
  workspace = new Workspace({
    views: { isNavigation: (type) => type === "markdown" },
    persistence,
  });
  const host = document.createElement("div");
  document.body.append(host);
  workspace.attachTo(host);
  act(() => workspace.hydrate(snapshot()));

  const portalHostEl = document.createElement("div");
  document.body.append(portalHostEl);
  const root = createRoot(portalHostEl);
  const app = { views: { get: () => ({ component: ProbeView }) } };
  act(() => {
    root.render(<LeafPortalHost workspace={workspace} app={app} />);
  });
  const controller = new DragController(workspace);
  harness = { workspace, persistence, controller, stats, root, host, portalHostEl };
  return harness;
}

// Drag moves are rAF-coalesced; flush frames synchronously by default so
// mid-drag assertions stay deterministic. The coalescing test below
// installs its own queued rAF to prove frames are actually deferred.
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (!harness) return;
  const current = harness;
  harness = null;
  current.controller.dispose();
  act(() => current.root.unmount());
  current.workspace.dispose();
  current.persistence.dispose();
  current.host.remove();
  current.portalHostEl.remove();
  document.querySelectorAll(".workspace-drag-shield, .workspace-drop-overlay, .workspace-fake-target-overlay, .workspace-fake-target-container, .workspace-drag-ghost").forEach((el) => el.remove());
  document.body.classList.remove("is-grabbing");
});

function leaf(id: string): WorkspaceLeaf {
  const found = harness?.workspace.getLeafById(id);
  if (!found) throw new Error(`leaf ${id} missing`);
  return found;
}

function tabsById(paneId: string): WorkspaceTabs {
  const found = harness?.workspace
    .getAllLeaves()
    .find((candidate) => candidate.parent?.id === paneId);
  if (!found?.parent) throw new Error(`pane ${paneId} missing`);
  return found.parent as unknown as WorkspaceTabs;
}

interface R {
  x: number;
  y: number;
  width: number;
  height: number;
}

function stubRect(el: Element | null | undefined, rect: R): void {
  if (!el) throw new Error("stub target missing");
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () =>
      ({
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        left: rect.x, top: rect.y,
        right: rect.x + rect.width, bottom: rect.y + rect.height,
        toJSON: () => ({}),
      }) as unknown as DOMRect,
  });
}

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

function stubTabs(
  tabs: WorkspaceTabs,
  container: R,
  header: R,
  body: R,
  tabRects: Record<string, R>,
): void {
  stubRect(tabs.containerEl, container);
  stubRect(tabs.headerEl, header);
  stubRect(tabs.bodyEl, body);
  for (const item of tabs.leaves) {
    const rect = tabRects[item.id];
    if (rect) stubRect(item.tabHeaderEl, rect);
  }
}

function stubStandardLayout(): void {
  const workspace = harness!.workspace;
  stubRect(workspace.leftRibbon.containerEl, { x: 0, y: 0, width: 48, height: 800 });
  stubRect(workspace.leftRibbon.leftDockToggleEl, { x: 4, y: 8, width: 40, height: 36 });
  stubRect(workspace.rightDockToggleEl, { x: 1166, y: 0, width: 34, height: 40 });
  stubRect(workspace.leftSplit.containerEl, { x: 48, y: 0, width: 252, height: 800 });
  stubRect(workspace.rightSplit.containerEl, { x: 1200, y: 0, width: 0, height: 800 });
  const stubPane = (paneId: string, container: R, header: R, body: R, tabRects: Record<string, R>) => {
    try {
      stubTabs(tabsById(paneId), container, header, body, tabRects);
    } catch {
      // The normalizer prunes panes emptied by an earlier move in a test.
    }
  };
  stubPane("pane-left", { x: 48, y: 0, width: 252, height: 800 }, { x: 48, y: 0, width: 252, height: 36 }, { x: 48, y: 36, width: 252, height: 764 }, { "leaf-l": { x: 52, y: 4, width: 80, height: 28 } });
  stubPane("pane-main-a", { x: 300, y: 0, width: 450, height: 800 }, { x: 300, y: 0, width: 450, height: 36 }, { x: 300, y: 36, width: 450, height: 764 }, { "leaf-a": { x: 304, y: 4, width: 120, height: 28 }, "leaf-b": { x: 428, y: 4, width: 120, height: 28 } });
  stubPane("pane-main-b", { x: 750, y: 0, width: 450, height: 800 }, { x: 750, y: 0, width: 450, height: 36 }, { x: 750, y: 36, width: 450, height: 764 }, { "leaf-c": { x: 754, y: 4, width: 120, height: 28 } });
  stubPane("pane-right", { x: 1200, y: 0, width: 0, height: 800 }, { x: 1200, y: 0, width: 0, height: 36 }, { x: 1200, y: 36, width: 0, height: 764 }, { "leaf-r": { x: 1200, y: 4, width: 0, height: 28 } });
}

function firePointer(target: EventTarget, type: string, x: number, y: number): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  act(() => {
    target.dispatchEvent(event);
  });
}

function fireTouchPointer(target: EventTarget, type: string, x: number, y: number): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  act(() => {
    target.dispatchEvent(event);
  });
}

function beginDrag(leafId: string, x: number, y: number): void {
  stubStandardLayout();
  const tab = leaf(leafId).tabHeaderEl;
  if (!tab) throw new Error(`tab header for ${leafId} missing`);
  firePointer(tab, "pointerdown", x, y);
}

function moveTo(x: number, y: number): void {
  firePointer(window, "pointermove", x, y);
}

function upAt(x: number, y: number): void {
  firePointer(window, "pointerup", x, y);
}

function overlayEl(): HTMLElement | null {
  return document.querySelector(".workspace-drop-overlay");
}

describe("DragController pointer behaviour", () => {
  it("docks a main leaf into the left dock header without unmounting or losing scroll", async () => {
    const { workspace, stats, persistence } = await makeHarness();
    const leafA = leaf("leaf-a");
    const containerBefore = leafA.containerEl;
    const scroller = leafA.contentEl.querySelector<HTMLElement>(".probe-scroll");
    if (!scroller) throw new Error("probe scroller missing");
    scroller.scrollTop = 121;
    scroller.scrollLeft = 33;

    beginDrag("leaf-a", 350, 18);
    moveTo(352, 19);
    expect(document.querySelector(".workspace-drag-shield")).toBeNull();
    moveTo(140, 24);
    expect(document.querySelector(".workspace-drag-shield")).not.toBeNull();
    const pillApproach = overlayEl();
    expect(pillApproach?.classList.contains("mod-pill")).toBe(true);
    expect(pillApproach?.dataset.dropDirection).toBe("center");
    upAt(140, 24);

    expect(leafA.containerEl).toBe(containerBefore);
    expect(leafA.isInSidedock()).toBe(true);
    expect(leafA.containerEl.closest(".mod-left-split")).not.toBeNull();
    expect(tabsById("pane-left").leaves.map((item) => item.id)).toEqual(["leaf-l", "leaf-a"]);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(stats.unmounts.get("leaf-a") ?? 0).toBe(0);
    expect(scroller.scrollTop).toBe(121);
    expect(scroller.scrollLeft).toBe(33);
    expect(document.querySelector(".workspace-drag-shield")).toBeNull();
    expect(overlayEl()).toBeNull();
    expect(persistence.isScheduled).toBe(true);
    expect(workspace.getLeafById("leaf-a")).toBe(leafA);
  });

  it("moves a dock leaf into main and across pane bodies with the same element", async () => {
    const { stats } = await makeHarness();
    const leafL = leaf("leaf-l");
    const containerBefore = leafL.containerEl;

    beginDrag("leaf-l", 80, 18);
    moveTo(900, 400);
    expect(overlayEl()?.dataset.dropDirection).toBe("center");
    upAt(900, 400);
    expect(leafL.containerEl).toBe(containerBefore);
    expect(leafL.isInSidedock()).toBe(false);
    expect(leafL.containerEl.closest(".mod-root")).not.toBeNull();
    expect(tabsById("pane-main-b").leaves.map((item) => item.id)).toEqual(["leaf-c", "leaf-l"]);
    expect(stats.mounts.get("leaf-l")).toBe(1);
    expect(stats.unmounts.get("leaf-l") ?? 0).toBe(0);

    beginDrag("leaf-l", 800, 18);
    moveTo(500, 400);
    upAt(500, 400);
    expect(tabsById("pane-main-a").leaves.map((item) => item.id)).toContain("leaf-l");
    expect(leafL.containerEl).toBe(containerBefore);
    expect(stats.mounts.get("leaf-l")).toBe(1);
  });

  it("creates a recursive vertical split inside a dock on bottom-edge hover", async () => {
    const { workspace, stats } = await makeHarness();
    const leafA = leaf("leaf-a");
    const dockTabs = tabsById("pane-left");

    beginDrag("leaf-a", 350, 18);
    moveTo(50, 400);
    const centreOverlay = overlayEl();
    expect(centreOverlay?.dataset.dropDirection).toBe("center");
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();
    expect(dockTabs.containerEl.style.opacity).not.toBe("0");

    moveTo(150, 790);
    expect(overlayEl()).toBe(centreOverlay);
    expect(overlayEl()?.dataset.dropDirection).toBe("bottom");
    // Fake-target is a clone of the pane: the real content stays visible
    // beside the drop zone instead of being replaced by a flat block.
    const fake = document.querySelector(".workspace-fake-target-overlay");
    expect(fake).not.toBeNull();
    expect(fake?.classList.contains("workspace-tabs")).toBe(true);
    expect(fake?.querySelector(".probe-view")).not.toBeNull();
    expect(dockTabs.containerEl.style.opacity).toBe("0");

    upAt(150, 790);
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();
    expect(overlayEl()).toBeNull();
    // splitLeafAt wraps the dock pane in a vertical split (sidedocks never
    // reuse their own axis), so the dock holds one split with two panes.
    const wrapSplit = workspace.leftSplit.children[0] as WorkspaceSplit;
    expect(wrapSplit.direction).toBe("vertical");
    expect(wrapSplit.children).toHaveLength(2);
    const secondPane = wrapSplit.children[1] as WorkspaceTabs;
    expect(secondPane.leaves.map((item) => item.id)).toEqual(["leaf-a"]);
    expect(tabsById("pane-left").leaves.map((item) => item.id)).toEqual(["leaf-l"]);
    expect(leafA.isInSidedock()).toBe(true);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(stats.unmounts.get("leaf-a") ?? 0).toBe(0);
    const serialized = workspace.serialize();
    expect(serialized.left.type).toBe("split");
    if (serialized.left.type === "split") {
      expect(serialized.left.direction).toBe("vertical");
    }
  });

  it("expands a collapsed dock when dropping on its dock toggle", async () => {
    const { workspace, stats } = await makeHarness();
    expect(workspace.rightSplit.collapsed).toBe(true);
    const leafB = leaf("leaf-b");

    beginDrag("leaf-b", 460, 18);
    moveTo(1180, 20);
    expect(overlayEl()?.dataset.dropKind).toBe("dock");
    expect(overlayEl()?.dataset.dropSide).toBe("right");
    upAt(1180, 20);

    expect(workspace.rightSplit.collapsed).toBe(false);
    expect(leafB.isInSidedock()).toBe(true);
    expect(tabsById("pane-right").leaves.map((item) => item.id)).toEqual(["leaf-r", "leaf-b"]);
    expect(stats.mounts.get("leaf-b")).toBe(1);
    expect(stats.unmounts.get("leaf-b") ?? 0).toBe(0);

    const leafL = leaf("leaf-l");
    beginDrag("leaf-l", 80, 18);
    stubRect(workspace.rightSplit.containerEl, { x: 1200, y: 0, width: 252, height: 800 });
    stubTabs(
      tabsById("pane-right"),
      { x: 1200, y: 0, width: 252, height: 800 },
      { x: 1200, y: 0, width: 252, height: 36 },
      { x: 1200, y: 36, width: 252, height: 764 },
      {
        "leaf-r": { x: 1204, y: 4, width: 80, height: 28 },
        "leaf-b": { x: 1288, y: 4, width: 80, height: 28 },
      },
    );
    moveTo(1400, 400);
    upAt(1400, 400);
    expect(leafL.isInSidedock()).toBe(true);
    expect(leafL.containerEl.closest(".mod-right-split")).not.toBeNull();
    expect(tabsById("pane-right").leaves.map((item) => item.id)).toEqual(["leaf-r", "leaf-b", "leaf-l"]);
    expect(stats.mounts.get("leaf-l")).toBe(1);
    expect(stats.unmounts.get("leaf-l") ?? 0).toBe(0);
  });

  it("splits a main pane on a bottom-edge drop and shows the fake target mid-drag", async () => {
    const { workspace, stats } = await makeHarness();
    const paneB = tabsById("pane-main-b");
    const splitSpy = vi.spyOn(workspace, "splitLeafAt");

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 790);
    expect(overlayEl()?.dataset.dropDirection).toBe("bottom");
    const fake = document.querySelector(".workspace-fake-target-overlay") as HTMLElement;
    expect(fake).not.toBeNull();
    expect(fake.classList.contains("workspace-tabs")).toBe(true);
    expect(fake.classList.contains("is-in-sidebar")).toBe(false);
    expect(fake.querySelector(".probe-view")).not.toBeNull();
    // The clone sits on the complement rect (pane minus the bottom wedge).
    expect(fake.style.transform).toBe("translate(750px, 0px)");
    const fakeBox = document.querySelector(".workspace-fake-target-container") as HTMLElement;
    expect(fakeBox.style.left).toBe("");
    expect(fakeBox.style.transform).toBe("");
    expect(paneB.containerEl.style.opacity).toBe("0");
    upAt(900, 790);
    expect(splitSpy).toHaveBeenCalledTimes(1);
    expect(splitSpy.mock.calls[0]?.[0]).toBe(paneB);
    expect(splitSpy.mock.calls[0]?.[1]?.id).toBe("leaf-a");
    expect(splitSpy.mock.calls[0]?.[2]).toBe("vertical");
    expect(splitSpy.mock.calls[0]?.[3]).toBe(false);
    splitSpy.mockRestore();

    expect(paneB.containerEl.style.opacity).not.toBe("0");
    const viaPaneB = leaf("leaf-a");
    expect(viaPaneB.parent?.id).not.toBe("pane-main-b");
    expect(viaPaneB.containerEl.closest(".mod-root")).not.toBeNull();
    expect(workspace.rootSplit.children.length).toBeGreaterThanOrEqual(2);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(stats.unmounts.get("leaf-a") ?? 0).toBe(0);
  });

  it("splits a sole-tab pane from its own edge and prunes the empty source", async () => {
    const { workspace, stats } = await makeHarness();
    const paneB = tabsById("pane-main-b");
    const sole = paneB.leaves[0]!;

    beginDrag(sole.id, 900, 18);
    moveTo(900, 790);
    expect(overlayEl()?.dataset.dropDirection).toBe("bottom");
    expect(document.querySelector(".workspace-fake-target-overlay")).not.toBeNull();
    upAt(900, 790);

    expect(paneB.leaves.length).toBe(0);
    expect(workspace.getAllLeaves().filter((item) => item.id === sole.id)).toHaveLength(1);
    expect(workspace.rootSplit.children.length).toBeGreaterThanOrEqual(2);
    expect(stats.mounts.get(sole.id)).toBe(1);
    expect(stats.unmounts.get(sole.id) ?? 0).toBe(0);
  });

  it("follows the pointer with a drag ghost naming the tab", async () => {
    await makeHarness();
    beginDrag("leaf-a", 350, 18);
    moveTo(400, 100);
    const ghost = document.querySelector(".workspace-drag-ghost") as HTMLElement;
    expect(ghost).not.toBeNull();
    expect(ghost.textContent).toContain(leaf("leaf-a").getTitle());
    expect(ghost.style.transform).toBe("translate(412px, 114px)");
    expect(document.body.classList.contains("is-grabbing")).toBe(true);
    upAt(400, 100);
    expect(document.querySelector(".workspace-drag-ghost")).toBeNull();
    expect(document.body.classList.contains("is-grabbing")).toBe(false);
  });

  it("starts a touch drag only after a long press", async () => {
    await makeHarness();
    stubStandardLayout();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      fireTouchPointer(leaf("leaf-a").tabHeaderEl, "pointerdown", 350, 18);
      act(() => {
        vi.advanceTimersByTime(249);
      });
      expect(document.querySelector(".workspace-drag-shield")).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(document.querySelector(".workspace-drag-shield")).not.toBeNull();
      expect(document.body.classList.contains("is-grabbing")).toBe(true);
      moveTo(900, 790);
      expect(overlayEl()?.dataset.dropDirection).toBe("bottom");
      upAt(900, 790);
      expect(document.querySelector(".workspace-drag-shield")).toBeNull();
      expect(document.body.classList.contains("is-grabbing")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a touch that moves before the long press as a scroll", async () => {
    await makeHarness();
    stubStandardLayout();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      fireTouchPointer(leaf("leaf-a").tabHeaderEl, "pointerdown", 350, 18);
      act(() => {
        vi.advanceTimersByTime(100);
      });
      moveTo(360, 18);
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(document.querySelector(".workspace-drag-shield")).toBeNull();
      expect(document.body.classList.contains("is-grabbing")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts cleanly on Escape and on pointercancel, restoring opacity and layout", async () => {
    const { workspace } = await makeHarness();
    const before = JSON.stringify(workspace.serialize());
    const paneB = tabsById("pane-main-b");

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 790);
    expect(document.querySelector(".workspace-fake-target-overlay")).not.toBeNull();
    expect(paneB.containerEl.style.opacity).toBe("0");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    expect(document.querySelector(".workspace-drag-shield")).toBeNull();
    expect(overlayEl()).toBeNull();
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();
    expect(paneB.containerEl.style.opacity).toBe("");
    expect(JSON.stringify(workspace.serialize())).toBe(before);

    const paneLeft = tabsById("pane-left");
    beginDrag("leaf-a", 350, 18);
    moveTo(150, 790);
    expect(paneLeft.containerEl.style.opacity).toBe("0");
    expect(
      document.querySelector(".workspace-fake-target-overlay")?.classList.contains("is-in-sidebar"),
    ).toBe(true);
    firePointer(window, "pointercancel", 150, 790);
    expect(document.querySelector(".workspace-drag-shield")).toBeNull();
    expect(overlayEl()).toBeNull();
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();
    expect(paneLeft.containerEl.style.opacity).toBe("");
    expect(JSON.stringify(workspace.serialize())).toBe(before);
    expect(leaf("leaf-a").parent?.id).toBe("pane-main-a");

    stubStandardLayout();
    firePointer(tabsById("pane-main-a").headerEl, "pointerdown", 700, 18);
    moveTo(900, 400);
    upAt(900, 400);
    expect(leaf("leaf-a").parent?.id).toBe("pane-main-b");
  });

  it("mints a pane via moveLeafToSide when the target dock is empty", async () => {
    const { workspace, stats } = await makeHarness();
    leaf("leaf-r").detach();
    const sideSpy = vi.spyOn(workspace, "moveLeafToSide");
    beginDrag("leaf-b", 460, 18);
    moveTo(1180, 20);
    expect(overlayEl()?.dataset.dropKind).toBe("dock");
    upAt(1180, 20);
    expect(sideSpy).toHaveBeenCalledTimes(1);
    expect(sideSpy.mock.calls[0]?.[0]?.id).toBe("leaf-b");
    expect(sideSpy.mock.calls[0]?.[1]).toBe("right");
    sideSpy.mockRestore();
    expect(workspace.rightSplit.collapsed).toBe(false);
    expect(leaf("leaf-b").isInSidedock()).toBe(true);
    expect(stats.mounts.get("leaf-b")).toBe(1);
    expect(stats.unmounts.get("leaf-b") ?? 0).toBe(0);
  });

  it("locks tab reordering in the header band and splits from the top sliver", async () => {
    const { workspace } = await makeHarness();
    const paneA = tabsById("pane-main-a");
    expect(paneA.leaves.map((item) => item.id)).toEqual(["leaf-a", "leaf-b"]);

    beginDrag("leaf-a", 340, 18);
    moveTo(520, 4);
    expect(overlayEl()?.dataset.dropKind).toBe("split");
    expect(overlayEl()?.dataset.dropDirection).toBe("top");

    // Below the sliver the header and upper body stay in tab-reorder mode.
    moveTo(520, 68);
    expect(overlayEl()?.dataset.dropKind).toBe("tab");
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();

    upAt(520, 68);
    expect(paneA.leaves.map((item) => item.id)).toEqual(["leaf-b", "leaf-a"]);
    expect(workspace.rootSplit.children.length).toBe(2);

    // The top sliver of the pane header splits above it.
    beginDrag("leaf-b", 340, 18);
    moveTo(520, 4);
    expect(overlayEl()?.dataset.dropKind).toBe("split");
    expect(overlayEl()?.dataset.dropDirection).toBe("top");
    upAt(520, 4);
    expect(workspace.rootSplit.children.length).toBeGreaterThanOrEqual(2);
  });

  it("drags a stacked spine tabHeaderEl into another pane", async () => {
    const { stats } = await makeHarness();
    const paneA = tabsById("pane-main-a");
    paneA.setStacked(true);
    const leafA = leaf("leaf-a");
    expect(leafA.tabHeaderEl.parentElement).toBe(paneA.bodyEl);
    beginDrag("leaf-a", 320, 100);
    moveTo(900, 400);
    upAt(900, 400);
    expect(tabsById("pane-main-b").leaves.map((item) => item.id)).toContain("leaf-a");
    expect(paneA.containerEl.classList.contains("mod-stacked")).toBe(true);
    expect(stats.mounts.get("leaf-a")).toBe(1);
    expect(stats.unmounts.get("leaf-a") ?? 0).toBe(0);
  });

  it("coalesces pointer moves into one rAF frame using the latest coords", async () => {
    await makeHarness();
    const queue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      queue.push(callback);
      return queue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    beginDrag("leaf-a", 350, 18);
    moveTo(140, 24);
    moveTo(900, 400);
    moveTo(150, 790);
    expect(queue).toHaveLength(1);
    expect(overlayEl()).toBeNull();

    act(() => queue[0]!(0));
    // Latest coords win: bottom split on the left dock, not the earlier
    // tab-centre targets the coalesced moves passed through.
    expect(overlayEl()?.dataset.dropDirection).toBe("bottom");
    expect(document.querySelector(".workspace-fake-target-overlay")).not.toBeNull();

    upAt(150, 790);
    expect(overlayEl()).toBeNull();
    expect(leaf("leaf-a").isInSidedock()).toBe(true);
  });

  it("hit-tests moves from rects cached at drag-start, recapturing after resize", async () => {
    const { workspace } = await makeHarness();
    beginDrag("leaf-a", 350, 18);
    moveTo(140, 24);

    const paneB = tabsById("pane-main-b");
    const counters = [
      countRectReads(paneB.containerEl),
      countRectReads(paneB.headerEl),
      countRectReads(paneB.bodyEl),
      countRectReads(leaf("leaf-c").tabHeaderEl!),
      countRectReads(workspace.leftSplit.containerEl),
      countRectReads(workspace.rightSplit.containerEl),
      countRectReads(workspace.rightDockToggleEl),
    ];
    const querySpy = vi.spyOn(workspace.containerEl, "querySelectorAll");

    moveTo(900, 400);
    moveTo(950, 420);
    moveTo(900, 790);
    expect(overlayEl()?.dataset.dropDirection).toBe("bottom");
    expect(counters.every((counter) => counter.calls() === 0)).toBe(true);
    expect(querySpy).not.toHaveBeenCalled();
    querySpy.mockRestore();

    // Layout moves and a resize invalidates the snapshot: the next move
    // recaptures, so the old pane-b spot no longer resolves to pane-b.
    stubRect(paneB.containerEl, { x: 2000, y: 0, width: 450, height: 800 });
    stubRect(paneB.headerEl, { x: 2000, y: 0, width: 450, height: 36 });
    stubRect(paneB.bodyEl, { x: 2000, y: 36, width: 450, height: 764 });
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    moveTo(900, 400);
    expect(overlayEl()).toBeNull();

    upAt(900, 400);
    expect(leaf("leaf-a").parent?.id).toBe("pane-main-a");
  });

  it("skips overlay DOM writes when a move resolves to the same target", async () => {
    await makeHarness();
    beginDrag("leaf-a", 350, 18);
    moveTo(900, 400);
    const overlay = overlayEl();
    expect(overlay).not.toBeNull();

    const records: MutationRecord[] = [];
    const observer = new MutationObserver((batch) => records.push(...batch));
    observer.observe(overlay!, { attributes: true });
    moveTo(900, 400);
    moveTo(910, 410);
    await new Promise((resolve) => setTimeout(resolve, 0));
    observer.disconnect();
    expect(records).toHaveLength(0);

    upAt(900, 400);
    expect(tabsById("pane-main-b").leaves.map((item) => item.id)).toContain("leaf-a");
  });

  it("keeps one clone while hovering the same pane and restores pane opacity", async () => {
    await makeHarness();
    const paneA = tabsById("pane-main-a");
    const paneB = tabsById("pane-main-b");

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 790);
    const first = document.querySelector(".workspace-fake-target-overlay");
    expect(first).not.toBeNull();
    expect(paneB.containerEl.style.opacity).toBe("0");

    moveTo(850, 790);
    expect(document.querySelector(".workspace-fake-target-overlay")).toBe(first);

    moveTo(500, 790);
    const second = document.querySelector(".workspace-fake-target-overlay");
    expect(second).not.toBe(first);
    expect(document.querySelectorAll(".workspace-fake-target-overlay")).toHaveLength(1);
    expect(paneB.containerEl.style.opacity).toBe("");
    expect(paneA.containerEl.style.opacity).toBe("0");

    moveTo(500, 400);
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();
    expect(paneA.containerEl.style.opacity).toBe("");

    upAt(500, 400);
    expect(document.querySelector(".workspace-fake-target-overlay")).toBeNull();
  });

  it("recaptures the snapshot after a mid-drag dock collapse", async () => {
    const { workspace } = await makeHarness();
    const paneB = tabsById("pane-main-b");

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 400);
    expect(overlayEl()?.dataset.dropKind).toBe("tab");

    // CmdOrCtrl+B mid-drag: the dock collapses and the main row reflows.
    act(() => {
      workspace.leftSplit.collapse();
    });
    stubRect(paneB.containerEl, { x: 2000, y: 0, width: 450, height: 800 });
    stubRect(paneB.headerEl, { x: 2000, y: 0, width: 450, height: 36 });
    stubRect(paneB.bodyEl, { x: 2000, y: 36, width: 450, height: 764 });

    // The old pane-b spot must no longer resolve against stale rects.
    moveTo(900, 400);
    expect(overlayEl()).toBeNull();
    // The new pane-b spot resolves against recaptured geometry.
    moveTo(2200, 400);
    expect(overlayEl()?.dataset.dropKind).toBe("tab");
    upAt(2200, 400);
    expect(tabsById("pane-main-b").leaves.map((item) => item.id)).toEqual(["leaf-c", "leaf-a"]);
  });

  it("does not target a pane closed mid-drag", async () => {
    const { workspace } = await makeHarness();

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 400);
    expect(overlayEl()).not.toBeNull();

    act(() => {
      workspace.closeLeaf(leaf("leaf-c"));
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    moveTo(900, 400);
    expect(overlayEl()).toBeNull();
    upAt(900, 400);
    expect(leaf("leaf-a").parent?.id).toBe("pane-main-a");
  });

  it("recaptures after a mid-drag toggle-stacked with no version bump", async () => {
    const { workspace } = await makeHarness();
    const paneB = tabsById("pane-main-b");

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 400);
    // Unstacked pill rides the header track (header y=0, pill at +6).
    expect(overlayEl()?.style.transform).toMatch(/, 6px\)$/);

    const versionBefore = workspace.getChangeVersion();
    stubRect(leaf("leaf-c").tabHeaderEl, { x: 754, y: 40, width: 120, height: 28 });
    act(() => {
      paneB.setStacked(true);
    });
    // Geometry-only change: no bumpVersion, so `subscribe` stays silent;
    // the mutation observer over the workspace subtree must invalidate.
    expect(workspace.getChangeVersion()).toBe(versionBefore);
    await new Promise((resolve) => setTimeout(resolve, 0));

    moveTo(900, 400);
    // Stacked pill rides the body track (body y=36, pill at +6).
    expect(overlayEl()?.style.transform).toMatch(/, 42px\)$/);
    upAt(900, 400);
    expect(tabsById("pane-main-b").leaves.map((item) => item.id)).toContain("leaf-a");
  });

  it("recaptures after a mid-drag scroll", async () => {
    await makeHarness();
    const paneB = tabsById("pane-main-b");

    beginDrag("leaf-a", 350, 18);
    moveTo(900, 400);
    expect(overlayEl()).not.toBeNull();

    stubRect(paneB.containerEl, { x: 2000, y: 0, width: 450, height: 800 });
    stubRect(paneB.headerEl, { x: 2000, y: 0, width: 450, height: 36 });
    stubRect(paneB.bodyEl, { x: 2000, y: 36, width: 450, height: 764 });
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    moveTo(900, 400);
    expect(overlayEl()).toBeNull();
    upAt(900, 400);
    expect(leaf("leaf-a").parent?.id).toBe("pane-main-a");
  });

  it("commits pointerup coords while a move frame is still pending", async () => {
    await makeHarness();
    const queue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      queue.push(callback);
      return queue.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    beginDrag("leaf-a", 350, 18);
    moveTo(140, 24);
    expect(queue).toHaveLength(1);
    expect(overlayEl()).toBeNull();

    upAt(900, 400);
    expect(tabsById("pane-main-b").leaves.map((item) => item.id)).toContain("leaf-a");

    // Flushing the cancelled frame afterwards is a no-op.
    act(() => queue[0]!(0));
    expect(overlayEl()).toBeNull();
  });
});
