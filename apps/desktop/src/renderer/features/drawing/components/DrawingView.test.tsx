import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewTabInfo } from "@workspace/views";
import { DrawingView } from "./DrawingView";

const holder = vi.hoisted(() => ({
  initialData: null as Record<string, unknown> | null,
  sourcePath: undefined as string | undefined,
  exportSvg: null as null | (() => Promise<void>),
  exportPng: null as null | (() => Promise<void>),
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
  }) => {
    holder.initialData = props.initialData;
    holder.sourcePath = props.sourcePath;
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
    exportSpies.exportSceneToSvg.mockClear();
    exportSpies.exportSceneToBlob.mockClear();
    exportSpies.downloadBlob.mockClear();
  });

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
});
