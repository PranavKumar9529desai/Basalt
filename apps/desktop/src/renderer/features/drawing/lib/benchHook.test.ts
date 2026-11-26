import { describe, expect, it } from "vitest";
import {
  notifyDrawingBenchReady,
  waitForDrawingReady,
  type DrawingReadyHandle,
} from "./benchHook";

describe("waitForDrawingReady", () => {
  it("waits until elements populate even if initial API ready had 0 elements", async () => {
    let elements: unknown[] = [];
    const fakeApi: DrawingReadyHandle = {
      getSceneElements: () => elements,
    };

    const pending = waitForDrawingReady(50, 1000);

    notifyDrawingBenchReady(fakeApi);

    elements = Array.from({ length: 50 }, (_, i) => ({ id: `el-${i}` }));
    notifyDrawingBenchReady(fakeApi);

    const resolved = await pending;
    expect(resolved).toBe(fakeApi);
  });
});
