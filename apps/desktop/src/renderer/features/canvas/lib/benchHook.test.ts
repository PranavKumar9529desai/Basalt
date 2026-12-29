import { afterEach, describe, expect, it } from "vitest";
import { markCanvasStage, setCanvasStageMarker } from "./benchHook";

afterEach(() => setCanvasStageMarker(null));

describe("canvas stage marks", () => {
  it("forwards marks while a marker is installed and no-ops without one", () => {
    const labels: string[] = [];
    setCanvasStageMarker((label) => labels.push(label));

    markCanvasStage("JSON.parse");
    markCanvasStage("loadDocument");
    markCanvasStage("initial mount");
    markCanvasStage("fitView");

    expect(labels).toEqual([
      "JSON.parse",
      "loadDocument",
      "initial mount",
      "fitView",
    ]);

    setCanvasStageMarker(null);
    markCanvasStage("after-teardown");

    expect(labels).toHaveLength(4);
  });
});
