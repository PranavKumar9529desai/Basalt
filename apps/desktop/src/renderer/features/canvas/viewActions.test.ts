// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanvasEdgeRenderer } from "./render/edgeRenderer";
import { CanvasNodeRenderer } from "./render/nodeRenderer";
import { CanvasCamera } from "./engine/camera";
import { CanvasSceneStore } from "./engine/sceneStore";
import type { CanvasDocument, CanvasNode } from "./types";
import { createCanvasActions, type CanvasActionDeps } from "./viewActions";
import type { CanvasPickers } from "./viewPickers";
import type { CanvasNativeViewServices } from "./viewTypes";

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  document.body.replaceChildren();
});

function setup(doc: CanvasDocument = { nodes: [], edges: [] }) {
  const wrapperEl = document.createElement("div");
  const worldEl = document.createElement("div");
  wrapperEl.appendChild(worldEl);
  document.body.appendChild(wrapperEl);
  const store = new CanvasSceneStore();
  store.load(doc);
  const camera = new CanvasCamera(1000, 800);
  camera.setViewport(500, 400, 0, true);
  const selection = new Set<string>();
  let counter = 0;
  const renderer = new CanvasNodeRenderer(worldEl, {
    onGroupLabelCommit: (nodeId, label) => {
      store.updateNode(nodeId, { label: label || undefined } as Partial<CanvasNode>);
    },
  });
  const selectionChanged = vi.fn();
  const requestRender = vi.fn();
  const deps: CanvasActionDeps = {
    store,
    camera,
    selection,
    nodeRenderer: renderer,
    edgeRenderer: {} as CanvasEdgeRenderer,
    pickers: {} as CanvasPickers,
    services: {} as CanvasNativeViewServices,
    queries: undefined,
    tabPath: "boards/test.canvas",
    createId: (prefix) => `${prefix}-${(counter += 1)}`,
    isReadOnly: () => false,
    selectionChanged,
    requestRender,
  };
  const actions = createCanvasActions(deps);
  cleanups.push(() => {
    renderer.destroy();
    wrapperEl.remove();
  });
  const render = () => {
    renderer.sync(Array.from(store.nodes.values()), [], {
      zoom: camera.zoom,
      selectedIds: selection,
    });
  };
  return { store, selection, renderer, actions, selectionChanged, requestRender, render };
}

function groups(store: CanvasSceneStore) {
  return Array.from(store.nodes.values()).filter(
    (node): node is Extract<CanvasNode, { type: "group" }> => node.type === "group",
  );
}

describe("Canvas group naming actions", () => {
  it("creates an add-group node named Untitled group and focuses its label", () => {
    const h = setup();
    h.actions.addGroup();

    const group = groups(h.store)[0]!;
    expect(group.label).toBe("Untitled group");
    expect([...h.selection]).toEqual([group.id]);
    expect(h.selectionChanged).toHaveBeenCalledOnce();
    expect(h.requestRender).toHaveBeenCalled();

    h.render();
    const label = h.renderer
      .getNodeElement(group.id)!
      .querySelector<HTMLDivElement>(".canvas-group-label")!;
    expect(h.renderer.getEditingNodeId()).toBe(group.id);
    expect(label.contentEditable).toBe("true");
    expect(label.style.display).toBe("");
    expect(window.getSelection()?.toString()).toBe("Untitled group");

    label.textContent = "Research";
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(h.store.getNode(group.id)).toMatchObject({ label: "Research" });
    expect(h.store.serialize().nodes?.find((node) => node.id === group.id)).toMatchObject({
      label: "Research",
    });
  });

  it("wraps the selection, selects only the new group, and edits its name", () => {
    const h = setup({
      nodes: [
        { id: "a", type: "text", text: "A", x: 0, y: 0, width: 100, height: 100 },
        { id: "b", type: "text", text: "B", x: 200, y: 100, width: 100, height: 100 },
      ],
      edges: [],
    });
    h.selection.add("a");
    h.selection.add("b");
    h.actions.groupSelection();

    const group = groups(h.store)[0]!;
    expect(group).toMatchObject({
      label: "Untitled group",
      x: -20,
      y: -20,
      width: 340,
      height: 240,
    });
    expect([...h.selection]).toEqual([group.id]);
    expect(h.selectionChanged).toHaveBeenCalledOnce();

    h.render();
    const label = h.renderer
      .getNodeElement(group.id)!
      .querySelector<HTMLDivElement>(".canvas-group-label")!;
    expect(h.renderer.getEditingNodeId()).toBe(group.id);
    expect(label.contentEditable).toBe("true");
    expect(label.textContent).toBe("Untitled group");
  });
});
