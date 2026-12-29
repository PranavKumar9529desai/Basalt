import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { editorRegistryMock } = vi.hoisted(() => {
  const controllers = new Map<string, unknown>();
  return {
    editorRegistryMock: {
      register: (leafId: string, controller: unknown) =>
        void controllers.set(leafId, controller),
      unregister: (leafId: string) => void controllers.delete(leafId),
      forEach: (fn: (controller: unknown) => void) =>
        controllers.forEach((controller) => fn(controller)),
    },
  };
});

vi.mock("../../features/editor/lib/registry", () => ({
  editorControllerRegistry: editorRegistryMock,
  getEditorControllerRegistry: () => editorRegistryMock,
}));

vi.mock("../../features/editor/runtime", () => ({
  getEditorControllerRegistry: () => editorRegistryMock,
}));

vi.mock("../../features/canvas", () => ({
  canvasFileDropAt: vi.fn(),
}));

import { createFileDragService, type FileDragService } from "./index";
import type { FlatTreeNode } from "../../features/vault";

const NOTE: FlatTreeNode = {
  name: "intro.md",
  path: "intro.md",
  kind: "file",
  depth: 0,
  childCount: 0,
};

const pointerEvent = (type: string, x: number, y: number, button = 0) =>
  new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true });

function pointerMove(x: number, y: number) {
  window.dispatchEvent(pointerEvent("pointermove", x, y));
}

function pointerUp(x: number, y: number) {
  window.dispatchEvent(pointerEvent("pointerup", x, y));
}

describe("fileDnd drag state (pointer path)", () => {
  let service: FileDragService;

  beforeEach(() => {
    service = createFileDragService();
    document.elementFromPoint = () => null;
  });

  afterEach(() => {
    service.dispose();
  });

  it("a plain click (below the move threshold) never starts a drag", () => {
    service.startPointerSession(NOTE, 100, 100);
    pointerMove(103, 103);
    expect(service.isDragging()).toBe(false);
    pointerUp(103, 103);
    expect(service.isDragging()).toBe(false);
  });

  it("shares drag state across subscribers on the same host service", () => {
    const first = vi.fn();
    const second = vi.fn();
    service.subscribe(first);
    service.subscribe(second);

    service.startPointerSession(NOTE, 100, 100);
    pointerMove(108, 108);
    expect(second).toHaveBeenCalled();
    expect(service.isDragging()).toBe(true);
    expect(service.getDraggedFile()).toEqual({ path: "intro.md", name: "intro.md" });

    pointerUp(108, 108);
    expect(service.isDragging()).toBe(false);
  });

  it("Escape cancels an in-flight drag and leaves no drag state", () => {
    const listener = vi.fn();
    service.subscribe(listener);
    service.startPointerSession(NOTE, 100, 100);
    pointerMove(108, 108);
    expect(service.isDragging()).toBe(true);

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(service.isDragging()).toBe(false);
    expect(listener).toHaveBeenCalled();

    pointerUp(108, 108);
    expect(service.isDragging()).toBe(false);
  });
});

describe("fileDnd editor drop", () => {
  let service: FileDragService;
  const view = {
    dom: null as unknown as Element,
    dispatch: vi.fn(),
    focus: vi.fn(),
    state: { selection: { main: { head: 4 } } },
  };
  const editorEl = {
    closest: (sel: string) => (sel === ".cm-editor" ? editorEl : null),
  } as unknown as Element;

  beforeEach(() => {
    service = createFileDragService();
    view.dispatch.mockClear();
    view.focus.mockClear();
    view.dom = editorEl;
    document.elementFromPoint = () => editorEl;
    editorRegistryMock.register("pane-1", {
      getView: () => view,
    } as never);
  });

  afterEach(() => {
    service.dispose();
    editorRegistryMock.unregister("pane-1");
  });

  it("dropping on an editor inserts [[wikilink]] at the caret", async () => {
    service.startPointerSession(NOTE, 100, 100);
    pointerMove(108, 108);
    pointerUp(108, 108);
    await vi.waitFor(() => {
      expect(view.dispatch).toHaveBeenCalledWith({
        changes: { from: 4, insert: "[[intro]]" },
      });
    });
    expect(view.focus).toHaveBeenCalled();
    expect(service.isDragging()).toBe(false);
  });

  it("a drop outside any editor or canvas is a no-op", () => {
    document.elementFromPoint = () => null;
    service.startPointerSession(NOTE, 100, 100);
    pointerMove(108, 108);
    pointerUp(108, 108);
    expect(view.dispatch).not.toHaveBeenCalled();
  });
});
