import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewStateRegistry, type ViewTabInfo } from "@workspace/app-api";
import { CanvasView } from "./CanvasView";

const flowState = vi.hoisted(() => ({
  viewport: { x: 0, y: 0, zoom: 1 },
  setViewport: vi.fn((vp: { x: number; y: number; zoom: number }) => {
    flowState.viewport = vp;
  }),
  defaultViewport: undefined as
    | { x: number; y: number; zoom: number }
    | undefined,
}));

vi.mock("@xyflow/react", () => ({
  ReactFlowProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  ReactFlow: (props: {
    defaultViewport?: { x: number; y: number; zoom: number };
    children?: React.ReactNode;
  }) => {
    flowState.defaultViewport = props.defaultViewport;
    return <>{props.children}</>;
  },
  Background: () => null,
  BackgroundVariant: { Dots: "dots" },
  ConnectionMode: { Loose: "loose" },
  ConnectionLineType: { Bezier: "bezier" },
  SelectionMode: { Partial: "partial" },
  MarkerType: { ArrowClosed: "arrowclosed" },
  useReactFlow: () => ({
    getViewport: () => flowState.viewport,
    setViewport: flowState.setViewport,
    screenToFlowPosition: (pos: { x: number; y: number }) => pos,
    fitView: vi.fn(),
  }),
}));

vi.mock("../lib/nodeKinds", () => ({
  assembleNodeTypes: () => ({}),
}));
vi.mock("../edges/CanvasEdge", () => ({
  CanvasEdge: () => null,
}));
vi.mock("./GuidelineLines", () => ({
  GuidelineLines: () => null,
}));
const sceneState = vi.hoisted(() => ({
  hasConflict: false,
}));

vi.mock("./CanvasToolbar", () => ({
  CanvasToolbar: () => null,
}));
vi.mock("./CanvasContextMenu", () => ({
  CanvasContextMenu: ({ anchor }: { anchor: { x: number; y: number } | null }) =>
    anchor ? <div data-test-ctx-menu="" /> : null,
}));
vi.mock("./NotePickerModal", () => ({
  NotePickerModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-test-note-picker="" /> : null,
}));
vi.mock("./AssetPickerModal", () => ({
  AssetPickerModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-test-asset-picker="" /> : null,
}));
vi.mock("../hooks/useCanvasKeyboard", () => ({
  useCanvasKeyboard: () => {},
}));
vi.mock("../hooks/useCanvasModals", () => ({
  useCanvasModals: () => ({
    isNotePickerOpen: false,
    setIsNotePickerOpen: vi.fn(),
    isAssetPickerOpen: false,
    setIsAssetPickerOpen: vi.fn(),
    handleSelectNote: vi.fn(),
    handleSelectAsset: vi.fn(),
  }),
}));
vi.mock("../hooks/useCanvasScene", () => ({
  useCanvasScene: () => ({
    nodes: [],
    edges: [],
    guidelines: {
      vertical: null,
      horizontal: null,
      verticalLines: [],
      horizontalLines: [],
    },
    containerRef: { current: null },
    hasConflict: sceneState.hasConflict,
    selectionCount: () => 0,
    groupSelection: vi.fn(),
    deleteSelection: vi.fn(),
    updateNodeData: vi.fn(),
    saveNow: vi.fn(),
    resolveConflictKeepMine: vi.fn(),
    resolveConflictReload: vi.fn(),
    onNodesChange: vi.fn(),
    onEdgesChange: vi.fn(),
    connect: {
      onConnect: vi.fn(),
      onConnectStart: vi.fn(),
      onConnectEnd: vi.fn(),
    },
    creators: {
      handleDoubleClick: vi.fn(),
      onNodeDragStart: vi.fn(),
      onNodeDragStop: vi.fn(),
      onDrop: vi.fn(),
      handleAddTextCard: vi.fn(),
      handleAddLink: vi.fn(),
      handleAddGroup: vi.fn(),
    },
    clipboard: { paste: vi.fn() },
    clearGhost: vi.fn(),
  }),
}));

function canvasTab(over: Partial<ViewTabInfo> = {}): ViewTabInfo {
  return {
    id: "leaf-canvas-1",
    path: "boards/one.canvas",
    title: "one",
    viewType: "canvas",
    docEpoch: 1,
    ...over,
  };
}

describe("<CanvasView /> view state lifecycle", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    sceneState.hasConflict = false;
    flowState.viewport = { x: 0, y: 0, zoom: 1 };
    flowState.defaultViewport = undefined;
    flowState.setViewport.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("round-trips canvas viewport through ViewStateRegistry across navigate, rename, and dispose", () => {
    const viewStates = new ViewStateRegistry();

    const first = canvasTab();
    const renamed = canvasTab({ path: "boards/one-renamed.canvas", docEpoch: 1 });
    const second = canvasTab({ path: "boards/two.canvas", docEpoch: 2 });

    act(() => {
      root.render(
        <CanvasView tab={first} leafId={first.id} viewContext={{ viewStates }} />,
      );
    });
    flowState.viewport = { x: 140, y: -60, zoom: 1.75 };

    const harvested = viewStates.harvest(first.id);
    expect(harvested).toEqual({
      type: "canvas",
      pan: { x: 140, y: -60 },
      zoom: 1.75,
    });

    // Rename (same docEpoch) must not write a stale entry for the old path.
    act(() => {
      root.render(
        <CanvasView tab={renamed} leafId={renamed.id} viewContext={{ viewStates }} />,
      );
    });
    expect(viewStates.pendingSize).toBe(0);

    // Navigate (new docEpoch) harvests outgoing viewport under the renamed path.
    act(() => {
      root.render(
        <CanvasView tab={second} leafId={second.id} viewContext={{ viewStates }} />,
      );
    });
    expect(viewStates.getPendingFileState("boards/one.canvas")).toBeUndefined();
    expect(viewStates.getPendingFileState("boards/one-renamed.canvas")).toEqual({
      type: "canvas",
      pan: { x: 140, y: -60 },
      zoom: 1.75,
    });

    // Unmount harvests active canvas and disposes provider cleanly.
    flowState.viewport = { x: -20, y: 35, zoom: 0.9 };
    act(() => {
      root.unmount();
    });
    expect(viewStates.size).toBe(0);
    expect(viewStates.harvest(first.id)).toBeUndefined();
    expect(viewStates.getPendingFileState("boards/two.canvas")).toEqual({
      type: "canvas",
      pan: { x: -20, y: 35 },
      zoom: 0.9,
    });

    // Remount restores harvested viewport cleanly.
    root = createRoot(container);
    act(() => {
      root.render(
        <CanvasView
          tab={canvasTab({ id: "leaf-canvas-2", viewState: harvested })}
          leafId="leaf-canvas-2"
          viewContext={{ viewStates }}
        />,
      );
    });
    expect(flowState.viewport).toEqual({ x: 140, y: -60, zoom: 1.75 });
    expect(flowState.defaultViewport).toEqual({ x: 140, y: -60, zoom: 1.75 });
  });

  it("uses injected viewContext and portals conflict banner outside leaf containment", () => {
    const viewStates = new ViewStateRegistry();
    const overlayHostEl = document.createElement("div");
    document.body.appendChild(overlayHostEl);
    sceneState.hasConflict = true;

    const first = canvasTab({ id: "leaf-canvas-injected" });
    act(() => {
      root.render(
        <CanvasView
          tab={first}
          leafId={first.id}
          viewContext={{ viewStates }}
          overlayHostEl={overlayHostEl}
          isVisible={true}
        />,
      );
    });

    flowState.viewport = { x: 10, y: 20, zoom: 1.25 };
    expect(viewStates.harvest(first.id)).toEqual({
      type: "canvas",
      pan: { x: 10, y: 20 },
      zoom: 1.25,
    });
    expect(container.querySelector("[data-canvas-conflict-banner]")).toBeNull();
    expect(overlayHostEl.querySelector("[data-canvas-conflict-banner]")).toBeTruthy();

    // Hiding the leaf suppresses its host-overlay conflict banner.
    act(() => {
      root.render(
        <CanvasView
          tab={first}
          leafId={first.id}
          viewContext={{ viewStates }}
          overlayHostEl={overlayHostEl}
          isVisible={false}
        />,
      );
    });
    expect(overlayHostEl.querySelector("[data-canvas-conflict-banner]")).toBeNull();

    overlayHostEl.remove();
  });
});
