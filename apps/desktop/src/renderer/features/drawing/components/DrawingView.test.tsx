import { render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ViewTabInfo } from "@workspace/views";
import { DrawingView } from "./DrawingView";

const holder = vi.hoisted(() => ({
  initialData: null as Record<string, unknown> | null,
}));

vi.mock("./ExcalidrawWrapper", () => ({
  ExcalidrawWrapper: (props: {
    initialData: Record<string, unknown> | null;
  }) => {
    holder.initialData = props.initialData;
    return null;
  },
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
  DrawingHeaderActions: () => null,
}));

describe("<DrawingView /> viewport restoration", () => {
  it("seeds ExcalidrawWrapper initialData.appState from tab.viewState", async () => {
    const tab: ViewTabInfo = {
      id: "tab-drawing-1",
      path: "Excalidraw/kubernetes.excalidraw.md",
      title: "kubernetes",
      viewType: "drawing",
      viewState: {
        type: "drawing",
        scrollX: -310,
        scrollY: 145,
        zoom: 1.14,
      },
    };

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
});
