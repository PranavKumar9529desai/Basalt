// @vitest-environment jsdom
import { createAgent } from "@workspace/ui/components/ui/agent";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CANVAS_CARD_MENU_MIME,
  mountCanvasChromeHost,
  type CanvasChromeActions,
} from "./chromeHost";
import {
  mountCanvasSelectionMenu,
  type CanvasSelectionMenuActions,
  type CanvasSelectionState,
} from "./selectionMenu";

function selectionActions(overrides: Partial<CanvasSelectionMenuActions> = {}): CanvasSelectionMenuActions {
  return {
    onDelete: vi.fn(),
    onColorChange: vi.fn(),
    onZoomToSelection: vi.fn(),
    onCreateGroup: vi.fn(),
    onEditNode: vi.fn(),
    onEditGroupLabel: vi.fn(),
    onGroupBackground: vi.fn(),
    onApplySelectionMode: vi.fn(),
    onLineDirectionChange: vi.fn(),
    onEditEdgeLabel: vi.fn(),
    onRemoveEdgeLabel: vi.fn(),
    ...overrides,
  };
}

function chromeActions(overrides: Partial<CanvasChromeActions> = {}): CanvasChromeActions {
  return {
    onAddTextCard: vi.fn(),
    onAddNote: vi.fn(),
    onAddMedia: vi.fn(),
    onZoomBy: vi.fn(),
    onResetZoom: vi.fn(),
    onZoomToFit: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onToggleReadOnly: vi.fn(),
    onSnapToGridChange: vi.fn(),
    onSnapToObjectsChange: vi.fn(),
    ...selectionActions(),
    ...overrides,
  };
}

function button(root: ParentNode, label: string): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

function menuItem(label: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent?.trim() === label,
    ) ?? null
  );
}

async function openMenu(trigger: HTMLButtonElement | null): Promise<void> {
  expect(trigger).not.toBeNull();
  trigger!.click();
  await Promise.resolve();
}

const cleanups: Array<() => void> = [];

function mountHost(actions = chromeActions()) {
  const wrapper = document.createElement("div");
  document.body.appendChild(wrapper);
  const host = mountCanvasChromeHost(wrapper, actions);
  cleanups.push(() => {
    host.destroy();
    wrapper.remove();
  });
  return { wrapper, host, actions };
}

function mountSelection(container: HTMLDivElement, actions = selectionActions()) {
  const menu = mountCanvasSelectionMenu(container, actions);
  cleanups.push(() => menu.destroy());
  return { menu, actions };
}

beforeAll(() => {
  if (typeof Element.prototype.getAnimations !== "function") {
    Element.prototype.getAnimations = () => [];
  }
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("CanvasCardMenu", () => {
  it("renders three labeled card buttons, clicks actions, and exports drag MIME data", () => {
    const { wrapper, actions } = mountHost();
    const menu = wrapper.querySelector("[data-canvas-card-menu]")!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>("[data-canvas-card-menu-item]")];
    expect(items.map((el) => el.dataset.canvasCardMenuItem)).toEqual(["text", "note", "media"]);
    expect(items.map((el) => el.getAttribute("aria-label"))).toEqual([
      "Add text card", "Add note from vault", "Add media from vault",
    ]);
    expect(items.every((el) => el.draggable)).toBe(true);
    for (const el of items) el.click();
    expect(actions.onAddTextCard).toHaveBeenCalledTimes(1);
    expect(actions.onAddNote).toHaveBeenCalledTimes(1);
    expect(actions.onAddMedia).toHaveBeenCalledTimes(1);
    const data = new Map<string, string>();
    const dragStart = new Event("dragstart", { bubbles: true });
    Object.defineProperty(dragStart, "dataTransfer", {
      value: { effectAllowed: "", setData: (key: string, value: string) => data.set(key, value) },
    });
    items[0]!.dispatchEvent(dragStart);
    expect(data.get(CANVAS_CARD_MENU_MIME)).toBe("text");
    expect(data.get("text/plain")).toBe("");
  });
});

describe("CanvasControls", () => {
  it("renders four control groups, zoom percentage, and undo/redo callback states", () => {
    const { wrapper, host, actions } = mountHost();
    host.sync({ canUndo: false, canRedo: true, zoom: 0 });
    const controls = wrapper.querySelector("[data-canvas-controls]")!;
    const groups = [...controls.querySelectorAll("[data-canvas-controls-group]")];
    expect(groups.map((el) => el.getAttribute("data-canvas-controls-group"))).toEqual([
      "settings", "zoom", "history", "help",
    ]);
    expect(button(controls, "Reset zoom")!.textContent).toBe("100%");
    expect(button(controls, "Undo")!.disabled).toBe(true);
    expect(button(controls, "Redo")!.disabled).toBe(false);
    button(controls, "Zoom in")!.click();
    button(controls, "Zoom out")!.click();
    button(controls, "Reset zoom")!.click();
    button(controls, "Zoom to fit")!.click();
    button(controls, "Redo")!.click();
    expect(actions.onZoomBy).toHaveBeenNthCalledWith(1, 0.5);
    expect(actions.onZoomBy).toHaveBeenNthCalledWith(2, -0.5);
    expect(actions.onResetZoom).toHaveBeenCalledTimes(1);
    expect(actions.onZoomToFit).toHaveBeenCalledTimes(1);
    expect(actions.onRedo).toHaveBeenCalledTimes(1);
    host.sync({ zoom: 1, canUndo: true, canRedo: false });
    expect(button(controls, "Reset zoom")!.textContent).toBe("200%");
    expect(button(controls, "Undo")!.disabled).toBe(false);
    expect(button(controls, "Redo")!.disabled).toBe(true);
  });

  it("toggles Snap to grid, Snap to objects, and Read-only from Quick Settings and Lock", async () => {
    const { wrapper, host, actions } = mountHost();
    host.sync({ snapToGrid: false, snapToObjects: false, readOnly: false });
    const controls = wrapper.querySelector("[data-canvas-controls]")!;
    await openMenu(button(controls, "Quick settings"));
    expect(menuItem("Snap to grid")).not.toBeNull();
    expect(menuItem("Snap to objects")).not.toBeNull();
    expect(menuItem("Read-only")).not.toBeNull();
    menuItem("Snap to grid")!.click();
    expect(actions.onSnapToGridChange).toHaveBeenCalledWith(true);
    await openMenu(button(controls, "Quick settings"));
    menuItem("Snap to objects")!.click();
    expect(actions.onSnapToObjectsChange).toHaveBeenCalledWith(true);
    await openMenu(button(controls, "Quick settings"));
    menuItem("Read-only")!.click();
    expect(actions.onToggleReadOnly).toHaveBeenCalledTimes(1);
    host.sync({ readOnly: true });
    expect(button(controls, "Quick settings")!.hidden).toBe(true);
    const unlock = button(controls, "Unlock canvas")!;
    expect(unlock.hidden).toBe(false);
    unlock.click();
    expect(actions.onToggleReadOnly).toHaveBeenCalledTimes(2);
  });

  it("opens the Help shortcuts popover", async () => {
    const { wrapper } = mountHost();
    const help = button(wrapper, "Canvas shortcuts")!;
    help.click();
    await Promise.resolve();
    const popover = document.querySelector<HTMLElement>("[data-canvas-help-popover]");
    expect(popover).not.toBeNull();
    expect(popover!.textContent).toContain("Canvas shortcuts");
    expect(popover!.textContent).toContain("Space + drag");
  });
});

describe("CanvasSelectionMenu", () => {
  function selectionContainer(width = 800, height = 600): HTMLDivElement {
    const container = document.createElement("div");
    document.body.appendChild(container);
    Object.defineProperty(container, "clientWidth", { value: width, configurable: true });
    Object.defineProperty(container, "clientHeight", { value: height, configurable: true });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const match = this.hasAttribute("data-canvas-selection-menu");
      return { width: match ? 120 : 0, height: match ? 36 : 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    return container;
  }

  const singleNode = (overrides: Partial<CanvasSelectionState["nodes"][number]> = {}) => ({
    id: "node-1", type: "text" as const, editable: true, ...overrides,
  });

  it("anchors above the selection, clamps inside the viewport, and hides while busy", () => {
    const container = selectionContainer();
    const { menu } = mountSelection(container);
    menu.sync({ anchor: { x: 400, y: 300 }, nodes: [singleNode()], edges: [] });
    let root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    expect(root).not.toBeNull();
    expect(root.style.left).toBe("340px");
    expect(root.style.top).toBe("256px");
    menu.sync({ anchor: { x: 795, y: 20 }, nodes: [singleNode()], edges: [] });
    root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    expect(root.style.left).toBe("670px");
    expect(root.style.top).toBe("10px");
    for (const hidden of ["hidden", "dragging", "resizing", "editing", "readOnly"]) {
      menu.sync({ anchor: { x: 400, y: 300 }, nodes: [singleNode()], edges: [], [hidden]: true } as unknown as CanvasSelectionState);
      expect(container.querySelector("[data-canvas-selection-menu]")).toBeNull();
    }
    menu.sync({ anchor: { x: 400, y: 300 }, nodes: [], edges: [] });
    expect(container.querySelector("[data-canvas-selection-menu]")).toBeNull();
  });

  it("renders common actions and the color submenu below the toolbar with wheel, presets, and clear", () => {
    const container = selectionContainer();
    const { menu, actions } = mountSelection(container);
    menu.sync({ anchor: { x: 400, y: 300 }, nodes: [singleNode()], edges: [] });
    let root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    expect(root.querySelector(".canvas-submenu")).toBeNull();
    button(root, "Delete")!.click();
    button(root, "Zoom to selection")!.click();
    button(root, "Edit")!.click();
    expect(actions.onDelete).toHaveBeenCalledTimes(1);
    expect(actions.onZoomToSelection).toHaveBeenCalledTimes(1);
    expect(actions.onEditNode).toHaveBeenCalledWith("node-1");
    button(root, "Color")!.click();
    root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    const toolbar = root.querySelector('[role="toolbar"][aria-label="Selection actions"]')!;
    const submenu = root.querySelector<HTMLElement>(".canvas-submenu")!;
    expect(submenu).not.toBeNull();
    expect(submenu.parentElement).toBe(toolbar);
    expect(submenu.className).toContain("top-full");
    expect(submenu.querySelectorAll("[data-canvas-color]")).toHaveLength(7);
    for (const id of ["", "1", "2", "3", "4", "5", "6"]) {
      expect(submenu.querySelector(`[data-canvas-color="${id}"]`)).not.toBeNull();
    }
    expect(submenu.querySelector('[data-canvas-color=""] svg')).toBeNull();
    expect(submenu.querySelector('[data-canvas-color=""]')!.textContent).toBe("");
    expect(submenu.querySelector('input[type="text"]')).toBeNull();
    expect(submenu.querySelector('input[type="color"][aria-label="Custom color picker"]')).not.toBeNull();
    button(submenu, "Purple color")!.click();
    button(submenu, "Clear color")!.click();
    const input = submenu.querySelector<HTMLInputElement>('input[type="color"]')!;
    input.value = "#12ab34";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(actions.onColorChange).toHaveBeenNthCalledWith(1, "6");
    expect(actions.onColorChange).toHaveBeenNthCalledWith(2, undefined);
    expect(actions.onColorChange).toHaveBeenNthCalledWith(3, "#12ab34");
  });

  it("offers Create group and the align/arrange/distribute/justify menu for multi-node selections", async () => {
    const container = selectionContainer();
    const { menu, actions } = mountSelection(container);
    menu.sync({
      anchor: { x: 400, y: 300 },
      nodes: [singleNode(), singleNode({ id: "node-2" })],
      edges: [],
    });
    const root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    button(root, "Create group")!.click();
    expect(actions.onCreateGroup).toHaveBeenCalledTimes(1);
    expect(button(root, "Edit")).toBeNull();
    await openMenu(button(root, "Align, arrange, distribute, justify"));
    expect(menuItem("Align center")).not.toBeNull();
    expect(menuItem("Arrange horizontally")).not.toBeNull();
    expect(menuItem("Distribute vertically")).not.toBeNull();
    expect(menuItem("Justify horizontally")).not.toBeNull();
    menuItem("Align center")!.click();
    expect(actions.onApplySelectionMode).toHaveBeenCalledWith("center", {});
  });

  it("offers group align, edit label, and background actions for a single group", async () => {
    const container = selectionContainer();
    const { menu, actions } = mountSelection(container);
    menu.sync({
      anchor: { x: 400, y: 300 },
      nodes: [singleNode({ id: "group-1", type: "group", label: "Group", backgroundStyle: "cover" })],
      edges: [],
    });
    const root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    expect(button(root, "Align, arrange, distribute, justify")).not.toBeNull();
    button(root, "Edit label")!.click();
    expect(actions.onEditGroupLabel).toHaveBeenCalledWith("group-1");
    await openMenu(button(root, "Background"));
    expect(menuItem("Set background")).not.toBeNull();
    expect(menuItem("Replace background")).not.toBeNull();
    expect(menuItem("Remove background")).not.toBeNull();
    expect(menuItem("Style: cover")).not.toBeNull();
    expect(menuItem("Style: ratio")).not.toBeNull();
    expect(menuItem("Style: repeat")).not.toBeNull();
    menuItem("Style: ratio")!.click();
    expect(actions.onGroupBackground).toHaveBeenCalledWith("group-1", "style-ratio");
  });

  it("offers edge line direction, edit label, and conditional remove label", async () => {
    const container = selectionContainer();
    const { menu, actions } = mountSelection(container);
    const edgeState: CanvasSelectionState = {
      anchor: { x: 400, y: 300 },
      nodes: [],
      edges: [{ id: "edge-1", label: "Flow", fromEnd: "none", toEnd: "arrow" }],
    };
    menu.sync(edgeState);
    const root = container.querySelector<HTMLElement>("[data-canvas-selection-menu]")!;
    await openMenu(button(root, "Line direction"));
    expect(menuItem("Nondirectional")).not.toBeNull();
    expect(menuItem("Unidirectional")).not.toBeNull();
    expect(menuItem("Bidirectional")).not.toBeNull();
    menuItem("Bidirectional")!.click();
    expect(actions.onLineDirectionChange).toHaveBeenCalledWith("edge-1", "arrow-arrow");
    button(root, "Edit label")!.click();
    expect(actions.onEditEdgeLabel).toHaveBeenCalledWith("edge-1");
    button(root, "Remove label")!.click();
    expect(actions.onRemoveEdgeLabel).toHaveBeenCalledWith("edge-1");
    menu.sync({ ...edgeState, edges: [{ id: "edge-1", fromEnd: "none", toEnd: "arrow" }] });
    expect(button(root, "Remove label")).toBeNull();
  });
});

describe("CanvasEdgeDropMenu and CanvasContextMenu", () => {
  it("dismisses edge drop menu on Escape, outside click, and action select", async () => {
    const { host } = mountHost();
    const onDismiss = vi.fn();
    host.showEdgeDropMenu(
      { x: 10, y: 20 },
      { onAddCard: vi.fn(), onAddNote: vi.fn(), onAddMedia: vi.fn(), onDismiss },
    );
    await Promise.resolve();
    expect(document.querySelector("[data-canvas-edge-drop-menu]")).not.toBeNull();
    expect(document.querySelector("[data-canvas-edge-drop-menu]")!.textContent).toContain("Add card");
    expect(menuItem("Add note from vault")).not.toBeNull();
    menuItem("Add media from vault")!.click();
    await Promise.resolve();
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-canvas-edge-drop-menu]")).toBeNull();
    host.showEdgeDropMenu({ x: 10, y: 20 }, {
      onAddCard: vi.fn(), onAddNote: vi.fn(), onAddMedia: vi.fn(), onDismiss,
    });
    await Promise.resolve();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(2);
    host.showEdgeDropMenu({ x: 10, y: 20 }, {
      onAddCard: vi.fn(), onAddNote: vi.fn(), onAddMedia: vi.fn(), onDismiss,
    });
    await Promise.resolve();
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(3);
  });

  it("exposes background, node, and edge context menus", async () => {
    const { host } = mountHost();
    const onAddCard = vi.fn();
    const onPaste = vi.fn();
    host.showContextMenu({ kind: "background", wx: 12, wy: 34 }, { x: 5, y: 6 }, { onAddCard, onPaste });
    await Promise.resolve();
    expect(document.querySelector("[data-canvas-context-menu]")).not.toBeNull();
    for (const label of ["Add text card", "Add note from vault", "Add media from vault", "Add web link", "Add group", "Paste"]) {
      expect(menuItem(label)).not.toBeNull();
    }
    menuItem("Add text card")!.click();
    expect(onAddCard).toHaveBeenCalledWith(12, 34);
    const onDeleteSelection = vi.fn();
    const onConvertToFile = vi.fn();
    host.showContextMenu({ kind: "node", id: "n1", nodeType: "text" }, { x: 5, y: 6 }, {
      onConvertToFile, onDeleteSelection,
    });
    await Promise.resolve();
    expect(menuItem("Edit")).not.toBeNull();
    menuItem("Convert to file")!.click();
    expect(onConvertToFile).toHaveBeenCalledWith("n1");
    host.showContextMenu({ kind: "edge", id: "e1" }, { x: 5, y: 6 }, { onDeleteSelection });
    await Promise.resolve();
    expect(menuItem("Edit label")).not.toBeNull();
    expect(menuItem("Follow connection")).not.toBeNull();
    menuItem("Delete")!.click();
    expect(onDeleteSelection).toHaveBeenCalledTimes(1);
  });
});

describe("Canvas chrome agent legibility", () => {
  it("publishes card menu, controls, quick settings, and selection actions to ui_snapshot", async () => {
    const agent = createAgent({ allow: () => true });
    const { host, actions } = mountHost();
    host.sync({
      canUndo: false,
      canRedo: false,
      zoom: 0,
      selection: {
        anchor: { x: 400, y: 300 },
        nodes: [{ id: "node-1", type: "text", editable: true }],
        edges: [],
      },
    });
    await Promise.resolve();
    const labels = () => agent.snapshot().map((entry) => entry.label).filter(Boolean);
    for (const label of [
      "Add text card", "Add note from vault", "Add media from vault",
      "Quick settings", "Zoom in", "Reset zoom", "Zoom to fit", "Zoom out",
      "Undo", "Redo", "Canvas shortcuts", "Delete", "Color", "Zoom to selection", "Edit",
    ]) {
      expect(labels()).toContain(label);
    }
    const addButton = agent.snapshot().find((entry) => entry.component === "button" && entry.label === "Add text card");
    expect(addButton).toBeDefined();
    const press = await agent.act({ steps: [{ ref: addButton!.ref, action: "press" }] });
    expect(press.ok).toBe(true);
    expect(actions.onAddTextCard).toHaveBeenCalledTimes(1);
    const quick = agent.snapshot().find((entry) => entry.component === "menu" && entry.label === "Quick settings");
    expect(quick).toBeDefined();
    const opened = await agent.act({ steps: [{ ref: quick!.ref, action: "setOpen", args: [true] }] });
    expect(opened.ok).toBe(true);
    await Promise.resolve();
    const openQuick = agent.snapshot().find((entry) => entry.component === "menu" && entry.label === "Quick settings");
    expect(openQuick?.open).toBe(true);
    expect(openQuick?.buttons).toEqual(expect.arrayContaining(["Snap to grid", "Snap to objects", "Read-only"]));
    const colorButton = agent.snapshot().find((entry) => entry.component === "button" && entry.label === "Color");
    await agent.act({ steps: [{ ref: colorButton!.ref, action: "press" }] });
    await Promise.resolve();
    expect(labels()).toContain("Clear color");
    expect(labels()).toContain("Purple color");
  });
});
