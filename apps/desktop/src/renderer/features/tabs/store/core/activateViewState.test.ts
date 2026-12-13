import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viewStateRegistry } from "@workspace/views";
import { registerFileViewStateExitListener } from "../../lib/viewStateExit";
import { createTestStore, type TestStore } from "./testUtils";

describe("outgoing tab viewState capture on tab switch", () => {
  let store: TestStore;
  const disposers: Array<() => void> = [];

  beforeEach(() => {
    store = createTestStore();
  });

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.();
    }
  });

  it("activateTab harvests the outgoing tab's viewState onto its TabModel and emits exit listener", () => {
    const drawingId = store
      .getState()
      .openTab({ path: "Excalidraw/kubernetes.excalidraw.md", viewType: "drawing" });
    const vaultId = store
      .getState()
      .openTab({ path: "folder://", viewType: "folder" }, { activate: false });

    const camera = {
      type: "drawing" as const,
      scrollX: -240,
      scrollY: 180,
      zoom: 1.14,
    };
    const reg = viewStateRegistry.register(drawingId, {
      getViewState: () => camera,
    });
    disposers.push(reg.dispose);

    const onExit = vi.fn();
    disposers.push(registerFileViewStateExitListener(onExit).dispose);

    store.getState().activateTab(vaultId);

    expect(store.getState().tabs[drawingId]?.viewState).toEqual(camera);
    expect(onExit).toHaveBeenCalledWith(
      "Excalidraw/kubernetes.excalidraw.md",
      camera,
    );
  });

  it("openTab (activate: true) harvests the previously active tab's viewState", () => {
    const drawingId = store
      .getState()
      .openTab({ path: "Excalidraw/arch.excalidraw.md", viewType: "drawing" });

    const camera = {
      type: "drawing" as const,
      scrollX: 42,
      scrollY: -99,
      zoom: 0.85,
    };
    const reg = viewStateRegistry.register(drawingId, {
      getViewState: () => camera,
    });
    disposers.push(reg.dispose);

    store.getState().openTab({ path: "note.md", viewType: "markdown" });

    expect(store.getState().tabs[drawingId]?.viewState).toEqual(camera);
  });

  it("newEmptyTab harvests the previously active tab's viewState", () => {
    const canvasId = store
      .getState()
      .openTab({ path: "board.canvas", viewType: "canvas" });

    const viewport = {
      type: "canvas" as const,
      pan: { x: 120, y: -60 },
      zoom: 1.25,
    };
    const reg = viewStateRegistry.register(canvasId, {
      getViewState: () => viewport,
    });
    disposers.push(reg.dispose);

    store.getState().newEmptyTab();

    expect(store.getState().tabs[canvasId]?.viewState).toEqual(viewport);
  });
});
