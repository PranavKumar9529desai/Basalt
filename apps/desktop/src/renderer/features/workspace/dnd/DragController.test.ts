// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "../core/Workspace";
import type { WorkspaceSnapshotV5 } from "../persistence/schema";
import { DragController } from "./DragController";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function stubRect(el: Element, rect: Rect): void {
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

function snapshot(): WorkspaceSnapshotV5 {
  return {
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: 0,
      children: [
        {
          id: "leaf-main",
          type: "leaf",
          state: { type: "markdown", state: { path: "main.md" } },
        },
      ],
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: true,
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
    active: "leaf-main",
  };
}

function pointer(type: string, x: number, y: number): MouseEvent {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: 1,
    clientX: x,
    clientY: y,
  });
}

let workspace: Workspace | null = null;
let drag: DragController | null = null;
let host: HTMLDivElement | null = null;
let overlayHost: HTMLDivElement | null = null;

afterEach(() => {
  vi.unstubAllGlobals();
  drag?.dispose();
  drag = null;
  workspace?.dispose();
  workspace = null;
  host?.remove();
  host = null;
  overlayHost?.remove();
  overlayHost = null;
});

describe("DragController pointer preview", () => {
  it("tracks the ghost synchronously and previews an edge split in a standalone overlay", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    host = document.createElement("div");
    overlayHost = document.createElement("div");
    document.body.append(host, overlayHost);
    workspace = new Workspace({ views: { isNavigation: () => true } });
    workspace.attachTo(host);
    workspace.hydrate(snapshot());

    const pane = workspace.rootSplit.children[0];
    const leaf = workspace.getLeafById("leaf-main");
    if (!pane || !(pane.containerEl.classList.contains("workspace-tabs")) || !leaf) {
      throw new Error("fixture pane/leaf missing");
    }
    const paneEl = pane.containerEl as HTMLElement;
    const headerEl = paneEl.querySelector<HTMLElement>(".workspace-tab-header-container");
    const innerEl = paneEl.querySelector<HTMLElement>(".workspace-tab-header-container-inner");
    const bodyEl = paneEl.querySelector<HTMLElement>(".workspace-tab-container");
    if (!headerEl || !innerEl || !bodyEl) throw new Error("fixture pane DOM missing");
    stubRect(paneEl, { x: 300, y: 0, width: 600, height: 600 });
    stubRect(headerEl, { x: 300, y: 0, width: 600, height: 40 });
    stubRect(innerEl, { x: 300, y: 0, width: 600, height: 40 });
    stubRect(bodyEl, { x: 300, y: 40, width: 600, height: 560 });
    stubRect(leaf.tabHeaderEl, { x: 306, y: 4, width: 120, height: 28 });

    drag = new DragController(workspace, { overlayHost });
    leaf.tabHeaderEl.dispatchEvent(pointer("pointerdown", 360, 18));
    window.dispatchEvent(pointer("pointermove", 896, 300));

    expect(drag.isDragging).toBe(true);
    expect(drag.overlay.ghostEl?.style.transform).toBe("translate(896px, 300px)");
    const preview = drag.overlay.fakeTargetEl;
    const shell = drag.overlay.fakeTargetContainerEl;
    expect(preview).not.toBeNull();
    expect(shell).not.toBeNull();
    expect(preview?.classList.contains("workspace-fake-target-overlay")).toBe(true);
    expect(preview?.style.width).not.toBe("0px");
    expect(paneEl.style.opacity).toBe("0");

    const clone = preview?.firstElementChild as HTMLElement | null;
    expect(clone?.classList.contains("workspace-tabs")).toBe(true);
    expect(clone?.closest(".workspace-split")).toBeNull();
    expect(clone?.getAttribute("data-workspace-item-id")).toBeNull();
    expect(clone?.querySelector("[data-leaf-id]")).toBeNull();

    window.dispatchEvent(pointer("pointerup", 896, 300));
    expect(drag.isDragging).toBe(false);
    expect(drag.overlay.fakeTargetEl).toBeNull();
    expect(overlayHost.childElementCount).toBe(0);
  });
});
