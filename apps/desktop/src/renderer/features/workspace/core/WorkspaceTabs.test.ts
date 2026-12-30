import { afterEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "./Workspace";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceRoot } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { WorkspaceSidedock } from "./WorkspaceSidedock";
import { DropOverlay } from "../dnd/dropOverlay";
import type { DropTarget } from "../dnd/hitTest";
import { DragController } from "../index";
import * as workspaceBarrel from "../index";
import { hitTest } from "../dnd/hitTest";
import type { WorkspaceSnapshotV5 } from "../persistence/schema";
import { firstTabsIn } from "./workspaceLayout";

let host: HTMLDivElement | null = null;
let workspace: Workspace | null = null;

afterEach(() => {
  workspace?.dispose();
  workspace = null;
  host?.remove();
  host = null;
});

function mdLeaf(id: string, path: string, pinned = false) {
  return {
    id,
    type: "leaf" as const,
    ...(pinned ? { pinned: true } : {}),
    state: { type: "markdown", state: { path } },
  };
}

function snapshot(): WorkspaceSnapshotV5 {
  return {
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 1,
      children: [
        mdLeaf("leaf-pinned", "pinned.md", true),
        mdLeaf("leaf-a", "a.md"),
        mdLeaf("leaf-b", "b.md"),
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 280,
      children: [],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 280,
      children: [],
    },
    active: "leaf-a",
  };
}

function makeWorkspace(): Workspace {
  host = document.createElement("div");
  document.body.append(host);
  workspace = new Workspace({ views: { isNavigation: () => true } });
  workspace.attachTo(host);
  workspace.hydrate(snapshot());
  return workspace;
}

function makeLeaf(id: string): WorkspaceLeaf {
  return new WorkspaceLeaf({
    id,
    viewType: "markdown",
    state: { path: `${id}.md` },
  });
}

function tabsWith(ids: string[], currentTab = 0) {
  const tabs = new WorkspaceTabs({ id: "pane-test" });
  const events: Array<string | null> = [];
  for (const id of ids) tabs.insertChild(makeLeaf(id));
  tabs.setCurrentTab(currentTab, { notify: false });
  tabs.onCurrentTabChange = (pane) => events.push(pane.getActiveLeaf()?.id ?? null);
  return { tabs, events };
}

function click(el: Element): void {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("WorkspaceTabs overflow menu", () => {
  it("mounts on the container, survives header refresh, and lists pane actions", () => {
    const ws = makeWorkspace();
    const tabs = firstTabsIn(ws.rootSplit);
    if (!tabs) throw new Error("no tabs");

    tabs.showOverflowMenu();
    const menu = tabs.containerEl.querySelector(".workspace-tab-overflow-menu");
    expect(menu).not.toBeNull();
    expect(tabs.headerEl.contains(menu)).toBe(false);
    expect(tabs.containerEl.contains(menu)).toBe(true);
    expect(menu?.querySelectorAll("[data-leaf-id]").length).toBe(3);

    tabs.setCurrentTab(2);
    expect(tabs.headerEl.contains(menu)).toBe(false);
    expect(tabs.containerEl.contains(menu)).toBe(true);

    const actions = Array.from(
      menu?.querySelectorAll("[data-pane-action]") ?? [],
    ).map((el) => el.getAttribute("data-pane-action"));
    expect(actions).toEqual([
      "split-right",
      "split-down",
      "toggle-stacked",
      "close-all-tabs",
    ]);
    tabs.closeOverflowMenu();
  });

  it("split-right opens an empty leaf in a new pane and activates it", () => {
    const ws = makeWorkspace();
    const tabs = firstTabsIn(ws.rootSplit);
    if (!tabs) throw new Error("no tabs");

    tabs.showOverflowMenu();
    const item = tabs.containerEl.querySelector(
      '[data-pane-action="split-right"]',
    );
    if (!item) throw new Error("split-right item missing");
    click(item);

    expect(ws.activeLeaf?.viewType).toBe("empty");
    expect(ws.getLeavesOfType("empty").length).toBe(1);
    expect(tabs.isOverflowMenuOpen()).toBe(false);
  });

  it("toggle-stacked flips the pane stacking state", () => {
    const ws = makeWorkspace();
    const tabs = firstTabsIn(ws.rootSplit);
    if (!tabs) throw new Error("no tabs");

    tabs.showOverflowMenu();
    const item = tabs.containerEl.querySelector(
      '[data-pane-action="toggle-stacked"]',
    );
    if (!item) throw new Error("toggle-stacked item missing");
    click(item);
    expect(tabs.stacked).toBe(true);
  });

  it("close-all-tabs closes unpinned leaves and keeps pinned ones", () => {
    const ws = makeWorkspace();
    const tabs = firstTabsIn(ws.rootSplit);
    if (!tabs) throw new Error("no tabs");

    tabs.showOverflowMenu();
    const item = tabs.containerEl.querySelector(
      '[data-pane-action="close-all-tabs"]',
    );
    if (!item) throw new Error("close-all-tabs item missing");
    click(item);

    expect(ws.getLeafById("leaf-pinned")).not.toBeNull();
    expect(ws.getLeafById("leaf-a")).toBeNull();
    expect(ws.getLeafById("leaf-b")).toBeNull();
  });

  it("close-all-tabs leaves one New tab placeholder when no leaf is pinned", () => {
    const ws = makeWorkspace();
    const tabs = firstTabsIn(ws.rootSplit);
    if (!tabs) throw new Error("no tabs");
    ws.getLeafById("leaf-pinned")?.setPinned(false);

    tabs.showOverflowMenu();
    const item = tabs.containerEl.querySelector(
      '[data-pane-action="close-all-tabs"]',
    );
    if (!item) throw new Error("close-all-tabs item missing");
    click(item);

    expect(tabs.leaves).toHaveLength(1);
    expect(tabs.leaves[0]?.viewType).toBe("empty");
    expect(ws.activeLeaf).toBe(tabs.leaves[0]);
  });

  it("invokes onPaneAction and falls back to a local toggle when unset", () => {
    const { tabs } = tabsWith(["leaf-1", "leaf-2"]);
    const seen: string[] = [];
    tabs.onPaneAction = (action) => seen.push(action);

    tabs.showOverflowMenu();
    const splitItem = tabs.containerEl.querySelector(
      '[data-pane-action="split-down"]',
    );
    if (!splitItem) throw new Error("split-down item missing");
    click(splitItem);
    expect(seen).toEqual(["split-down"]);
    expect(tabs.stacked).toBe(false);

    const standalone = tabsWith(["leaf-1", "leaf-2"]).tabs;
    standalone.showOverflowMenu();
    const toggle = standalone.containerEl.querySelector(
      '[data-pane-action="toggle-stacked"]',
    );
    if (!toggle) throw new Error("toggle-stacked item missing");
    click(toggle);
    expect(standalone.stacked).toBe(true);
  });
});

describe("WorkspaceTabs currentTab shifting", () => {
  it("increments currentTab when inserting at or before the active tab", () => {
    const { tabs, events } = tabsWith(["leaf-a", "leaf-b", "leaf-c"], 1);
    tabs.insertChild(makeLeaf("leaf-x"), 0);
    expect(tabs.currentTab).toBe(2);
    expect(tabs.getActiveLeaf()?.id).toBe("leaf-b");
    expect(events).toEqual([]);

    const atCurrent = tabsWith(["leaf-a", "leaf-b", "leaf-c"], 1);
    atCurrent.tabs.insertChild(makeLeaf("leaf-y"), 1);
    expect(atCurrent.tabs.currentTab).toBe(2);
    expect(atCurrent.tabs.getActiveLeaf()?.id).toBe("leaf-b");
    expect(atCurrent.events).toEqual([]);
  });

  it("does not shift currentTab on append or first insert", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b"], 0);
    tabs.insertChild(makeLeaf("leaf-c"));
    expect(tabs.currentTab).toBe(0);
    expect(tabs.getActiveLeaf()?.id).toBe("leaf-a");

    const empty = new WorkspaceTabs({ id: "pane-empty" });
    empty.insertChild(makeLeaf("leaf-only"));
    expect(empty.currentTab).toBe(0);
    expect(empty.getActiveLeaf()?.id).toBe("leaf-only");
  });

  it("decrements currentTab when removing a leaf before the active tab", () => {
    const { tabs, events } = tabsWith(["leaf-a", "leaf-b", "leaf-c"], 2);
    const first = tabs.leaves[0];
    if (!first) throw new Error("missing leaf");
    tabs.removeChild(first);
    expect(tabs.currentTab).toBe(1);
    expect(tabs.getActiveLeaf()?.id).toBe("leaf-c");
    expect(events).toEqual([]);
  });

  it("fires onCurrentTabChange only when the active leaf is removed", () => {
    const middle = tabsWith(["leaf-a", "leaf-b", "leaf-c"], 1);
    const leafB = middle.tabs.leaves[1];
    if (!leafB) throw new Error("missing leaf");
    middle.tabs.removeChild(leafB);
    expect(middle.tabs.getActiveLeaf()?.id).toBe("leaf-c");
    expect(middle.events).toEqual(["leaf-c"]);

    const last = tabsWith(["leaf-a", "leaf-b", "leaf-c"], 2);
    const leafC = last.tabs.leaves[2];
    if (!leafC) throw new Error("missing leaf");
    last.tabs.removeChild(leafC);
    expect(last.tabs.getActiveLeaf()?.id).toBe("leaf-b");
    expect(last.events).toEqual(["leaf-b"]);
  });
});

describe("background pane tab close", () => {
  function makeTwoPaneWorkspace(): Workspace {
    host = document.createElement("div");
    document.body.append(host);
    workspace = new Workspace({ views: { isNavigation: () => true } });
    workspace.attachTo(host);
    workspace.hydrate({
      version: 5,
      main: {
        id: "main-split",
        type: "split",
        direction: "horizontal",
        children: [
          {
            id: "pane-a",
            type: "tabs",
            currentTab: 0,
            children: [mdLeaf("leaf-a1", "a1.md"), mdLeaf("leaf-a2", "a2.md")],
          },
          {
            id: "pane-b",
            type: "tabs",
            currentTab: 1,
            children: [mdLeaf("leaf-b1", "b1.md"), mdLeaf("leaf-b2", "b2.md")],
          },
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: false,
        width: 280,
        children: [],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 280,
        children: [],
      },
      active: "leaf-a1",
    });
    return workspace;
  }

  function panesOf(ws: Workspace): WorkspaceTabs[] {
    const panes: WorkspaceTabs[] = [];
    ws.iterateTabs((tabs) => {
      panes.push(tabs);
      return true;
    });
    return panes;
  }

  it("preserves workspace.activeLeaf when the current tab of an inactive pane closes", () => {
    const ws = makeTwoPaneWorkspace();
    const paneB = panesOf(ws)[1];
    if (!paneB) throw new Error("missing background pane");
    expect(ws.activeLeaf?.id).toBe("leaf-a1");
    const closing = paneB.getActiveLeaf();
    if (!closing) throw new Error("missing background current leaf");
    expect(closing.id).toBe("leaf-b2");

    paneB.requestCloseLeaf(closing);

    expect(ws.getLeafById("leaf-b2")).toBeNull();
    expect(paneB.getActiveLeaf()?.id).toBe("leaf-b1");
    expect(ws.activeLeaf?.id).toBe("leaf-a1");
  });

  it("preserves workspace.activeLeaf when a background leaf detaches directly", () => {
    const ws = makeTwoPaneWorkspace();
    const paneB = panesOf(ws)[1];
    if (!paneB) throw new Error("missing background pane");
    const closing = paneB.getActiveLeaf();
    if (!closing) throw new Error("missing background current leaf");

    closing.detach();

    expect(ws.getLeafById("leaf-b2")).toBeNull();
    expect(paneB.getActiveLeaf()?.id).toBe("leaf-b1");
    expect(ws.activeLeaf?.id).toBe("leaf-a1");
  });

  it("reassigns workspace.activeLeaf within the pane when its current tab closes", () => {
    const ws = makeTwoPaneWorkspace();
    const paneA = panesOf(ws)[0];
    if (!paneA) throw new Error("missing active pane");
    const closing = paneA.getActiveLeaf();
    if (!closing) throw new Error("missing active current leaf");
    expect(closing.id).toBe("leaf-a1");

    paneA.requestCloseLeaf(closing);

    expect(ws.getLeafById("leaf-a1")).toBeNull();
    expect(paneA.getActiveLeaf()?.id).toBe("leaf-a2");
    expect(ws.activeLeaf?.id).toBe("leaf-a2");
  });
});

describe("header refresh geometry phases", () => {
  it("defers overflow-badge geometry reads until after paint and cancels on dispose", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb) => {
        frames.push(cb);
        return frames.length;
      });
    const { tabs } = tabsWith(["leaf-a", "leaf-b"]);
    const read = vi.spyOn(tabs.headerEl, "getBoundingClientRect");
    tabs.refreshHeader();
    tabs.refreshHeader();
    expect(read).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);

    frames[0]!(0);
    expect(read).not.toHaveBeenCalled();
    expect(frames).toHaveLength(2);
    frames[1]!(0);
    expect(read).toHaveBeenCalledTimes(1);

    tabs.refreshHeader();
    tabs.dispose();
    frames[2]!(0);
    frames[3]?.(0);
    expect(read).toHaveBeenCalledTimes(1);
    raf.mockRestore();
  });

  it("does not measure the strip or rebuild the overflow menu on activation", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b", "leaf-c"]);
    tabs.showOverflowMenu();
    const menu = tabs.containerEl.querySelector<HTMLElement>(
      ".workspace-tab-overflow-menu",
    );
    if (!menu) throw new Error("overflow menu missing");
    const button = tabs.containerEl.querySelector<HTMLElement>(
      ".workspace-tab-overflow-button",
    );
    if (!button) throw new Error("overflow button missing");
    const events: string[] = [];
    const rect = (top: number, bottom: number): DOMRect =>
      ({
        top,
        bottom,
        left: 0,
        right: 100,
        width: 100,
        height: bottom - top,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;
    vi.spyOn(tabs.containerEl, "getBoundingClientRect").mockImplementation(() => {
      events.push("read:anchor");
      return rect(10, 30);
    });
    vi.spyOn(button, "getBoundingClientRect").mockImplementation(() => {
      events.push("read:anchor");
      return rect(10, 30);
    });
    const replaceChildren = vi.spyOn(menu, "replaceChildren").mockImplementation(() => {
      events.push("write:menu");
    });
    const topBefore = menu.style.top;

    tabs.setCurrentTab(1);

    expect(events).toEqual([]);
    expect(replaceChildren).not.toHaveBeenCalled();
    expect(menu.style.top).toBe(topBefore);
  });

});

describe("minimal DOM reconciliation", () => {
  it("tabs sync inserts only the new leaf element into the body", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b", "leaf-c"]);
    const observer = new MutationObserver(() => {});
    observer.observe(tabs.bodyEl, { childList: true });
    const inserted = makeLeaf("leaf-x");
    tabs.insertChild(inserted, 1);
    const records = observer.takeRecords();
    observer.disconnect();

    const added = records.flatMap((r) => Array.from(r.addedNodes));
    const removed = records.flatMap((r) => Array.from(r.removedNodes));
    expect(added).toEqual([inserted.containerEl]);
    expect(removed).toEqual([]);
    expect(Array.from(tabs.bodyEl.children)).toEqual(
      tabs.leaves.map((leaf) => leaf.containerEl),
    );
  });

  it("split sync never detaches unchanged sibling panes", () => {
    const root = new WorkspaceRoot("root-test");
    const paneA = new WorkspaceTabs({ id: "pane-a" });
    const paneB = new WorkspaceTabs({ id: "pane-b" });
    root.insertChild(paneA);
    root.insertChild(paneB);

    const observer = new MutationObserver(() => {});
    observer.observe(root.containerEl, { childList: true });
    const paneC = new WorkspaceTabs({ id: "pane-c" });
    root.insertChild(paneC);
    const records = observer.takeRecords();
    observer.disconnect();

    const added = records.flatMap((r) => Array.from(r.addedNodes));
    const removed = records.flatMap((r) => Array.from(r.removedNodes));
    expect(added).toContain(paneC.containerEl);
    expect(added).not.toContain(paneA.containerEl);
    expect(added).not.toContain(paneB.containerEl);
    expect(removed).not.toContain(paneA.containerEl);
    expect(removed).not.toContain(paneB.containerEl);
  });
});

describe("leaf-owned tab headers", () => {
  it("reuses the exact tabHeaderEl node across title, pin and activation", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b"]);
    const leaf = tabs.leaves[0];
    if (!leaf) throw new Error("missing leaf");
    const header = leaf.tabHeaderEl;
    expect(tabs.innerEl.contains(header)).toBe(true);

    leaf.setTitle("Renamed");
    expect(leaf.tabHeaderEl).toBe(header);
    expect(tabs.innerEl.contains(header)).toBe(true);
    expect(
      header.querySelector(".workspace-tab-header-inner-title")?.textContent,
    ).toBe("Renamed");

    leaf.setPinned(true);
    expect(leaf.tabHeaderEl).toBe(header);
    expect(header.classList.contains("mod-pinned")).toBe(true);
    expect(
      header.querySelector<HTMLElement>(
        ".workspace-tab-header-inner-close-button",
      )?.hidden,
    ).toBe(true);

    tabs.setCurrentTab(1);
    expect(leaf.tabHeaderEl).toBe(header);
    expect(header.getAttribute("aria-selected")).toBe("false");
    const active = tabs.leaves[1];
    if (!active) throw new Error("missing second leaf");
    expect(active.tabHeaderEl.classList.contains("is-active")).toBe(true);
    expect(active.tabHeaderEl.getAttribute("aria-selected")).toBe("true");
  });
});

describe("stacked spine layout", () => {
  it("interleaves the same header and pane nodes in the horizontal body", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b", "leaf-c"]);
    const headers = tabs.leaves.map((leaf) => leaf.tabHeaderEl);

    tabs.setStacked(true);
    expect(tabs.leaves.map((leaf) => leaf.tabHeaderEl)).toEqual(headers);
    expect(Array.from(tabs.bodyEl.children)).toEqual(
      tabs.leaves.flatMap((leaf) => [leaf.tabHeaderEl, leaf.containerEl]),
    );
    expect(tabs.innerEl.children).toHaveLength(0);
    for (const header of headers) {
      expect(header.classList.contains("workspace-stacked-spine")).toBe(true);
    }
    for (const leaf of tabs.leaves) {
      expect(leaf.containerEl.hidden).toBe(false);
    }
    expect(headers[0]?.style.position).toBe("sticky");
    expect(headers[0]?.style.left).not.toBe("");

    tabs.setStacked(false);
    expect(tabs.leaves.map((leaf) => leaf.tabHeaderEl)).toEqual(headers);
    expect(Array.from(tabs.bodyEl.children)).toEqual(
      tabs.leaves.map((leaf) => leaf.containerEl),
    );
    for (const header of headers) {
      expect(tabs.innerEl.contains(header)).toBe(true);
    }
  });

  it("keeps every stacked leaf unculled while scrolling", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b", "leaf-c"], 1);
    tabs.setStacked(true);

    for (const leaf of tabs.leaves) {
      expect(leaf.containerEl.classList.contains("is-hidden")).toBe(false);
      expect(leaf.containerEl.hidden).toBe(false);
    }

    tabs.bodyEl.scrollLeft = 1600;
    tabs.bodyEl.dispatchEvent(new Event("scroll"));

    for (const leaf of tabs.leaves) {
      expect(leaf.containerEl.classList.contains("is-hidden")).toBe(false);
    }
  });

  it("scrolls the active tab into view when toggling stacked mode on and only converts wheel on spines", () => {
    const { tabs } = tabsWith(["leaf-a", "leaf-b", "leaf-c", "leaf-d"], 3);
    const scrollTo = vi.fn();
    Object.defineProperty(tabs.bodyEl, "scrollTo", {
      value: scrollTo,
      configurable: true,
    });

    tabs.setStacked(true);
    expect(scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "auto" }),
    );
    for (const leaf of tabs.leaves) {
      expect(leaf.containerEl.hidden).toBe(false);
    }

    tabs.bodyEl.scrollLeft = 0;
    const contentWheel = new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true });
    tabs.leaves[0]?.contentEl.dispatchEvent(contentWheel);
    expect(tabs.bodyEl.scrollLeft).toBe(0);
    expect(contentWheel.defaultPrevented).toBe(false);

    const spineWheel = new WheelEvent("wheel", { deltaY: 120, bubbles: true, cancelable: true });
    tabs.leaves[0]?.tabHeaderEl.dispatchEvent(spineWheel);
    expect(tabs.bodyEl.scrollLeft).toBe(120);
    expect(spineWheel.defaultPrevented).toBe(true);
  });
});

function splitTarget(
  tabs: WorkspaceTabs,
  rect: { x: number; y: number; width: number; height: number },
  side: DropTarget["side"] = "main",
): DropTarget {
  return {
    kind: "split",
    direction: "right",
    side,
    tabs,
    overlayRect: rect,
    rect,
    complementRect: rect,
    insertIndex: null,
    pill: false,
  };
}

describe("drop overlay fake target", () => {
  it("positions a preview overlay that contains the cloned pane at 100%", () => {
    const tabs = new WorkspaceTabs({ id: "pane-fake" });
    const leaf = makeLeaf("leaf-fake");
    leaf.contentEl.textContent = "pane body";
    tabs.insertChild(leaf);
    const frame = document.createElement("iframe");
    frame.src = "about:blank";
    leaf.contentEl.append(frame);

    const overlayHost = document.createElement("div");
    document.body.append(overlayHost);
    const overlay = new DropOverlay({ host: overlayHost });
    const rect = { x: 50, y: 0, width: 100, height: 200 };
    overlay.setTarget(splitTarget(tabs, rect));

    const shell = overlay.fakeTargetContainerEl;
    const preview = overlay.fakeTargetEl;
    expect(shell).not.toBeNull();
    expect(preview).not.toBeNull();
    expect(shell?.classList.contains("workspace-fake-target-container")).toBe(true);
    expect(shell?.classList.contains("mod-root")).toBe(true);
    expect(preview?.parentElement).toBe(shell);
    expect(preview?.classList.contains("workspace-fake-target-overlay")).toBe(true);
    expect(preview?.classList.contains("workspace-tabs")).toBe(false);
    expect(preview?.style.transform).toBe("translate(50px, 0px)");
    expect(preview?.style.width).toBe("100px");
    expect(preview?.style.height).toBe("200px");
    expect(preview?.hasAttribute("inert")).toBe(true);

    const clone = preview?.firstElementChild as HTMLElement | null;
    expect(clone?.classList.contains("workspace-tabs")).toBe(true);
    expect(clone?.classList.contains("workspace-fake-target-overlay")).toBe(false);
    expect(clone?.getAttribute("data-workspace-item-id")).toBeNull();
    expect(clone?.querySelector("[data-leaf-id]")).toBeNull();
    expect(clone?.querySelector("[id]")).toBeNull();
    expect(clone?.querySelector("iframe")).toBeNull();
    expect(clone?.querySelector(".workspace-fake-target-placeholder")).not.toBeNull();
    expect(clone?.textContent).toContain("pane body");
    expect(tabs.containerEl.style.opacity).toBe("0");

    overlay.dispose();
    expect(overlay.fakeTargetEl).toBeNull();
    expect(overlay.fakeTargetContainerEl).toBeNull();
    expect(tabs.containerEl.style.opacity).toBe("");
    overlayHost.remove();
  });

  it("reuses the preview within a pane and carries sidedock context", () => {
    const tabs = new WorkspaceTabs({ id: "pane-fake" });
    tabs.insertChild(makeLeaf("leaf-fake"));
    const overlayHost = document.createElement("div");
    document.body.append(overlayHost);
    const overlay = new DropOverlay({ host: overlayHost });
    const first = { x: 400, y: 0, width: 300, height: 600 };
    overlay.setTarget(splitTarget(tabs, first, "left"));

    const shell = overlay.fakeTargetContainerEl;
    const preview = overlay.fakeTargetEl;
    const clone = preview?.firstElementChild;
    expect(shell?.classList.contains("mod-sidedock")).toBe(true);
    expect(shell?.classList.contains("is-in-sidebar")).toBe(true);
    expect(preview?.classList.contains("is-in-sidebar")).toBe(true);
    expect(preview?.style.transform).toBe("translate(400px, 0px)");

    overlay.setTarget(splitTarget(tabs, { x: 420, y: 0, width: 280, height: 600 }, "left"));
    expect(overlay.fakeTargetContainerEl).toBe(shell);
    expect(overlay.fakeTargetEl).toBe(preview);
    expect(preview?.firstElementChild).toBe(clone);
    expect(preview?.style.transform).toBe("translate(420px, 0px)");
    expect(preview?.style.width).toBe("280px");

    overlay.hideTarget();
    expect(overlay.fakeTargetEl).toBeNull();
    expect(overlay.fakeTargetContainerEl).toBeNull();
    expect(tabs.containerEl.style.opacity).toBe("");
    overlayHost.remove();
  });

  it("moves the drag ghost directly to pointer coordinates", () => {
    const tabs = new WorkspaceTabs({ id: "pane-ghost" });
    const leaf = makeLeaf("leaf-ghost");
    tabs.insertChild(leaf);
    const overlayHost = document.createElement("div");
    document.body.append(overlayHost);
    const overlay = new DropOverlay({ host: overlayHost });

    overlay.showGhost(leaf, 10, 20);
    expect(overlay.ghostEl?.style.transform).toBe("translate(10px, 20px)");
    expect(overlay.ghostEl?.textContent).toContain("leaf-ghost");
    overlay.moveGhost(35, 45);
    expect(overlay.ghostEl?.style.transform).toBe("translate(35px, 45px)");

    overlay.dispose();
    expect(overlay.ghostEl).toBeNull();
    overlayHost.remove();
  });
});

describe("workspace barrel exports", () => {
  it("re-exports only the public drag surface", () => {
    expect(typeof DragController).toBe("function");
    expect(typeof DropOverlay).toBe("function");
    expect(typeof hitTest).toBe("function");
    expect("hitTest" in workspaceBarrel).toBe(false);
    expect("DropOverlay" in workspaceBarrel).toBe(false);
    expect("snapshotScrollOffsets" in workspaceBarrel).toBe(false);
    expect("createDomElement" in workspaceBarrel).toBe(false);
  });

  it("always renders the tabstrip glyph; CSS scopes markdown visibility", () => {
    const mdLeaf = new WorkspaceLeaf({
      id: "md-1",
      viewType: "markdown",
      state: { path: "note.md" },
      getIcon: () => "file-text",
    });
    const mdIcon = mdLeaf.tabHeaderEl.querySelector<HTMLElement>(
      ".workspace-tab-header-inner-icon",
    );
    // The glyph stays in the DOM; visibility is structural CSS:
    // main-area markdown tabs hide it, sidedock icon-only tabs show it.
    // Rendering order (leaf built before its pane joins the dock, as in
    // hydration) therefore cannot strand an empty dock tab.
    expect(mdIcon?.hidden).toBe(false);
    expect(mdIcon?.querySelector("svg")).not.toBeNull();

    const graphLeaf = new WorkspaceLeaf({
      id: "graph-1",
      viewType: "graph",
      getIcon: () => "git-fork",
    });
    const graphIcon = graphLeaf.tabHeaderEl.querySelector<HTMLElement>(
      ".workspace-tab-header-inner-icon",
    );
    expect(graphIcon?.hidden).toBe(false);
    expect(graphIcon?.querySelector("svg")).not.toBeNull();

    const dockTabs = new WorkspaceTabs({ id: "dock-icon-tabs" });
    dockTabs.insertChild(mdLeaf);
    const dock = new WorkspaceSidedock({
      id: "dock-icon-test",
      side: "right",
      collapsed: false,
    });
    dock.insertChild(dockTabs);
    expect(mdLeaf.isInSidedock()).toBe(true);
    expect(mdIcon?.hidden).toBe(false);
    expect(mdIcon?.querySelector("svg")).not.toBeNull();
  });
});
