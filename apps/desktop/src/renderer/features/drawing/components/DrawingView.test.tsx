import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewStateRegistry, type ViewTabInfo } from "@workspace/app-api";
import { DrawingView } from "./DrawingView";

const holder = vi.hoisted(() => ({
  initialData: null as Record<string, unknown> | null,
  sourcePath: undefined as string | undefined,
  onApiReady: null as null | ((api: unknown) => void),
  exportSvg: null as null | (() => Promise<void>),
  exportPng: null as null | (() => Promise<void>),
  hasConflict: false,
}));

const exportSpies = vi.hoisted(() => ({
  exportSceneToSvg: vi.fn(async (..._args: unknown[]) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    return svg as unknown as SVGSVGElement;
  }),
  exportSceneToBlob: vi.fn(async (..._args: unknown[]) => new Blob()),
  downloadBlob: vi.fn(),
}));

vi.mock("./ExcalidrawWrapper", () => ({
  ExcalidrawWrapper: (props: {
    initialData: Record<string, unknown> | null;
    sourcePath?: string;
    onApiReady?: (api: unknown) => void;
  }) => {
    holder.initialData = props.initialData;
    holder.sourcePath = props.sourcePath;
    holder.onApiReady = props.onApiReady ?? null;
    return null;
  },
}));

vi.mock("../lib/export", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/export")>()),
  exportSceneToSvg: exportSpies.exportSceneToSvg,
  exportSceneToBlob: exportSpies.exportSceneToBlob,
  downloadBlob: exportSpies.downloadBlob,
}));

vi.mock("../hooks/useDrawingState", () => ({
  useDrawingState: () => ({
    isLoaded: true,
    hasConflict: holder.hasConflict,
    viewMode: "canvas" as const,
    initialData: {
      elements: [],
      appState: { viewBackgroundColor: "transparent", gridSize: 20 },
      files: {},
    },
    rawMarkdown: "",
    sceneDataRef: { current: { elements: [], appState: {}, files: {} } },
    onSceneChange: vi.fn(),
    setRawMarkdown: vi.fn(),
    toggleViewMode: vi.fn(),
    resolveConflictKeepMine: vi.fn(),
    resolveConflictReload: vi.fn(),
  }),
}));

vi.mock("./DrawingHeaderActions", () => ({
  DrawingHeaderActions: (props: {
    onExportSvg: () => Promise<void>;
    onExportPng: () => Promise<void>;
  }) => {
    holder.exportSvg = props.onExportSvg;
    holder.exportPng = props.onExportPng;
    return null;
  },
}));

const drawingTab = (over: Partial<ViewTabInfo> = {}): ViewTabInfo => ({
  id: "tab-drawing-1",
  path: "Excalidraw/kubernetes.excalidraw.md",
  title: "kubernetes",
  viewType: "drawing",
  ...over,
});

describe("<DrawingView /> viewport restoration", () => {
  beforeEach(() => {
    holder.initialData = null;
    holder.sourcePath = undefined;
    holder.onApiReady = null;
    holder.hasConflict = false;
    exportSpies.exportSceneToSvg.mockClear();
    exportSpies.exportSceneToBlob.mockClear();
    exportSpies.downloadBlob.mockClear();
  });

  afterEach(() => {});

  it("seeds ExcalidrawWrapper initialData.appState from tab.viewState", async () => {
    const tab = drawingTab({
      viewState: {
        type: "drawing",
        scrollX: -310,
        scrollY: 145,
        zoom: 1.14,
      },
    });

    render(<DrawingView tab={tab} leafId="leaf-1" />);

    await waitFor(() => {
      expect(holder.initialData).not.toBeNull();
    });

    expect(holder.initialData?.appState).toMatchObject({
      viewBackgroundColor: "transparent",
      gridSize: 20,
      scrollX: -310,
      scrollY: 145,
      zoom: { value: 1.14 },
    });
  });

  it("resets the captured viewport when the same leaf navigates to another drawing", async () => {
    const first = drawingTab({
      viewState: { type: "drawing", scrollX: -310, scrollY: 145, zoom: 1.14 },
    });
    const second = drawingTab({
      path: "Excalidraw/two.excalidraw.md",
      title: "two",
      docEpoch: 2,
      viewState: { type: "drawing", scrollX: 88, scrollY: -22, zoom: 0.8 },
    });

    const view = render(<DrawingView tab={first} leafId="leaf-1" />);
    await waitFor(() => expect(holder.initialData).not.toBeNull());
    expect(holder.initialData?.appState).toMatchObject({
      scrollX: -310,
      scrollY: 145,
    });

    view.rerender(<DrawingView tab={second} leafId="leaf-1" />);
    await waitFor(() => {
      expect(holder.initialData?.appState).toMatchObject({
        scrollX: 88,
        scrollY: -22,
        zoom: { value: 0.8 },
      });
    });
  });

  it("hands the drawing path to the canvas and to both export pipelines", async () => {
    render(<DrawingView tab={drawingTab()} leafId="leaf-1" />);
    await waitFor(() => expect(holder.sourcePath).toBeDefined());
    expect(holder.sourcePath).toBe("Excalidraw/kubernetes.excalidraw.md");

    await holder.exportSvg!();
    await holder.exportPng!();

    for (const call of [
      exportSpies.exportSceneToSvg.mock.calls[0],
      exportSpies.exportSceneToBlob.mock.calls[0],
    ]) {
      expect(call?.[3]).toMatchObject({
        transclusionDeps: {
          sourcePath: "Excalidraw/kubernetes.excalidraw.md",
        },
      });
    }
  });

  it("round-trips drawing viewport through ViewStateRegistry across navigate, rename, and dispose", async () => {
    const viewStates = new ViewStateRegistry();
    const first = drawingTab({
      path: "Excalidraw/one.excalidraw.md",
      docEpoch: 1,
    });
    const renamed = drawingTab({
      path: "Excalidraw/one-renamed.excalidraw.md",
      docEpoch: 1,
    });
    const second = drawingTab({
      path: "Excalidraw/two.excalidraw.md",
      docEpoch: 2,
    });

    const view = render(
      <DrawingView tab={first} leafId="leaf-1" viewContext={{ viewStates }} />,
    );
    await waitFor(() => expect(holder.onApiReady).not.toBeNull());
    let viewport = { scrollX: -120, scrollY: 64, zoom: { value: 1.5 } };
    holder.onApiReady!({ getAppState: () => viewport });

    const harvested = viewStates.harvest(first.id);
    expect(harvested).toEqual({
      type: "drawing",
      scrollX: -120,
      scrollY: 64,
      zoom: 1.5,
    });

    // Rename (same docEpoch) keeps the provider active without writing a stale old path.
    view.rerender(
      <DrawingView tab={renamed} leafId="leaf-1" viewContext={{ viewStates }} />,
    );
    expect(viewStates.pendingSize).toBe(0);

    // Navigate (new docEpoch) harvests outgoing viewport under the renamed path.
    view.rerender(
      <DrawingView tab={second} leafId="leaf-1" viewContext={{ viewStates }} />,
    );
    expect(viewStates.getPendingFileState("Excalidraw/one.excalidraw.md")).toBeUndefined();
    expect(viewStates.getPendingFileState("Excalidraw/one-renamed.excalidraw.md")).toEqual({
      type: "drawing",
      scrollX: -120,
      scrollY: 64,
      zoom: 1.5,
    });

    // Unmount harvests the active drawing and disposes its registration cleanly.
    viewport = { scrollX: 12, scrollY: -34, zoom: { value: 0.75 } };
    view.unmount();
    expect(viewStates.size).toBe(0);
    expect(viewStates.harvest(first.id)).toBeUndefined();
    expect(viewStates.getPendingFileState("Excalidraw/two.excalidraw.md")).toEqual({
      type: "drawing",
      scrollX: 12,
      scrollY: -34,
      zoom: 0.75,
    });

    // Restore on remount seeds initialData.appState from harvested viewState.
    render(
      <DrawingView
        tab={drawingTab({ viewState: harvested })}
        leafId="leaf-2"
        viewContext={{ viewStates }}
      />,
    );
    await waitFor(() => expect(holder.initialData).not.toBeNull());
    expect(holder.initialData?.appState).toMatchObject({
      scrollX: -120,
      scrollY: 64,
      zoom: { value: 1.5 },
    });
  });

  it("uses injected viewContext and renders conflict banner in host overlay layer only when visible", async () => {
    const viewStates = new ViewStateRegistry();
    const overlayHostEl = document.createElement("div");
    document.body.appendChild(overlayHostEl);
    holder.hasConflict = true;

    const tab = drawingTab({ id: "tab-drawing-injected" });
    const view = render(
      <DrawingView
        tab={tab}
        leafId={tab.id}
        viewContext={{ viewStates }}
        overlayHostEl={overlayHostEl}
        isVisible={true}
      />,
    );

    await waitFor(() => expect(holder.onApiReady).not.toBeNull());
    holder.onApiReady!({ getAppState: () => ({ scrollX: 5, scrollY: 9, zoom: { value: 2 } }) });
    expect(viewStates.harvest(tab.id)).toEqual({
      type: "drawing",
      scrollX: 5,
      scrollY: 9,
      zoom: 2,
    });
    expect(view.container.querySelector("[data-drawing-conflict-banner]")).toBeNull();
    expect(overlayHostEl.querySelector("[data-drawing-conflict-banner]")).toBeTruthy();

    view.rerender(
      <DrawingView
        tab={tab}
        leafId={tab.id}
        viewContext={{ viewStates }}
        overlayHostEl={overlayHostEl}
        isVisible={false}
      />,
    );
    expect(overlayHostEl.querySelector("[data-drawing-conflict-banner]")).toBeNull();

    overlayHostEl.remove();
  });
});
