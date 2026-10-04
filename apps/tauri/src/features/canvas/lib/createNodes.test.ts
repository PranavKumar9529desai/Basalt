import { describe, expect, it, vi } from "vitest";
import { createNodeCreators } from "./createNodes";
import type { SceneCore } from "./scene";

describe("createNodeCreators", () => {
  it("sanitizes handleAddTextCard when called with MouseEvent or invalid arguments", () => {
    const addNode = vi.fn();
    const screenToFlowPosition = vi.fn().mockReturnValue({ x: 300, y: 200 });
    const scene = {
      addNode,
      reactFlowInstance: { screenToFlowPosition } as any,
    } as unknown as SceneCore;

    const creators = createNodeCreators({
      scene,
      tab: { path: "test.canvas" },
    });

    // 1. Invoked with no arguments (e.g. from toolbar)
    creators.handleAddTextCard();
    expect(addNode).toHaveBeenLastCalledWith("text", { x: 300, y: 200 });

    // 2. Invoked with a MouseEvent-like object (passed from DOM onClick)
    const fakeMouseEvent = {
      clientX: 50,
      clientY: 50,
      preventDefault: () => {},
    } as any;
    creators.handleAddTextCard(fakeMouseEvent);
    expect(addNode).toHaveBeenLastCalledWith("text", { x: 300, y: 200 });

    // 3. Invoked with valid finite numbers
    creators.handleAddTextCard(150, 250);
    expect(addNode).toHaveBeenLastCalledWith("text", { x: 150, y: 250 });

    // 4. Invoked with NaN
    creators.handleAddTextCard(NaN, NaN);
    expect(addNode).toHaveBeenLastCalledWith("text", { x: 300, y: 200 });
  });

  it("handles double click on pane", () => {
    const addNode = vi.fn();
    const screenToFlowPosition = vi.fn().mockReturnValue({ x: 120, y: 340 });
    const scene = {
      addNode,
      reactFlowInstance: { screenToFlowPosition } as any,
    } as unknown as SceneCore;

    const creators = createNodeCreators({
      scene,
      tab: { path: "test.canvas" },
    });

    const paneTarget = document.createElement("div");
    paneTarget.classList.add("react-flow__pane");

    creators.handleDoubleClick({
      target: paneTarget,
      clientX: 100,
      clientY: 200,
    } as any);

    expect(addNode).toHaveBeenCalledWith("text", { x: 120, y: 340 });
  });
});
