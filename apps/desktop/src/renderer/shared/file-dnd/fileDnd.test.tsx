import { act, renderHook } from "@testing-library/react";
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

vi.mock("../../features/editor", () => ({
  getEditorControllerRegistry: () => editorRegistryMock,
}));

vi.mock("../../features/canvas", () => ({
  canvasFileDropAt: vi.fn(),
}));

import {
  createFileDragService,
  useFileDrag,
  type FileDragService,
} from "./index";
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

function hookHandlePointerDown(result: {
  current: ReturnType<typeof useFileDrag>;
}) {
  return (node: FlatTreeNode, x: number, y: number) =>
    act(() =>
      result.current.handleFilePointerDown(
        node,
        pointerEvent("pointerdown", x, y) as unknown as React.PointerEvent,
      ),
    );
}

function pointerMove(x: number, y: number) {
  act(() => window.dispatchEvent(pointerEvent("pointermove", x, y)));
}

function pointerUp(x: number, y: number) {
  act(() => window.dispatchEvent(pointerEvent("pointerup", x, y)));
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
    const { result } = renderHook(() => useFileDrag(service));
    hookHandlePointerDown(result)(NOTE, 100, 100);
    pointerMove(103, 103);
    expect(result.current.isDraggingFile).toBe(false);
    pointerUp(103, 103);
    expect(result.current.isDraggingFile).toBe(false);
  });

  it("isDraggingFile is shared across hook instances on the same host service", () => {
    const first = renderHook(() => useFileDrag(service));
    const second = renderHook(() => useFileDrag(service));
    hookHandlePointerDown(first.result)(NOTE, 100, 100);
    pointerMove(108, 108);
    expect(second.result.current.isDraggingFile).toBe(true);
    pointerUp(108, 108);
    expect(second.result.current.isDraggingFile).toBe(false);
  });

  it("Escape cancels an in-flight drag and leaves no drag state", () => {
    const { result } = renderHook(() => useFileDrag(service));
    hookHandlePointerDown(result)(NOTE, 100, 100);
    pointerMove(108, 108);
    expect(result.current.isDraggingFile).toBe(true);

    act(() =>
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
    );
    expect(result.current.isDraggingFile).toBe(false);

    pointerUp(108, 108);
    expect(result.current.isDraggingFile).toBe(false);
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
    const { result } = renderHook(() => useFileDrag(service));
    hookHandlePointerDown(result)(NOTE, 100, 100);
    pointerMove(108, 108);
    pointerUp(108, 108);
    await vi.waitFor(() => {
      expect(view.dispatch).toHaveBeenCalledWith({
        changes: { from: 4, insert: "[[intro]]" },
      });
    });
    expect(view.focus).toHaveBeenCalled();
    expect(result.current.isDraggingFile).toBe(false);
  });

  it("a drop outside any editor or canvas is a no-op", () => {
    document.elementFromPoint = () => null;
    const { result } = renderHook(() => useFileDrag(service));
    hookHandlePointerDown(result)(NOTE, 100, 100);
    pointerMove(108, 108);
    pointerUp(108, 108);
    expect(view.dispatch).not.toHaveBeenCalled();
  });
});
