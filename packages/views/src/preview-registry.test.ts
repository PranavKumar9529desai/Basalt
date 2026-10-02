import { describe, expect, it } from "vitest";
import { PreviewRegistry, type PreviewDescriptor } from "./preview-registry";

describe("PreviewRegistry", () => {
  it("registers and retrieves preview descriptors", () => {
    const registry = new PreviewRegistry();
    const dummyComponent = () => null;
    const desc: PreviewDescriptor = {
      type: "drawing",
      component: dummyComponent,
    };

    registry.register(desc);
    expect(registry.get("drawing")).toBe(desc);
    expect(registry.get("unknown")).toBeUndefined();
    expect(registry.getAll()).toHaveLength(1);

    registry.unregister("drawing");
    expect(registry.get("drawing")).toBeUndefined();
  });
});
