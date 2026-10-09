import { describe, expect, it } from "vitest";
import { LeafRegistry } from "./leaf-registry";

describe("LeafRegistry (ADR-011, ADR-049)", () => {
  it("registers and retrieves custom leaves", () => {
    const registry = new LeafRegistry();
    registry.register({
      type: "basalt.tldraw",
      name: "TLDraw Canvas",
      extensions: [".tldraw"],
      component: () => null,
      dataMode: "text",
      pluginId: "com.example.tldraw",
    });

    const leaf = registry.get("basalt.tldraw");
    expect(leaf).toBeDefined();
    expect(leaf?.name).toBe("TLDraw Canvas");
    expect(leaf?.pluginId).toBe("com.example.tldraw");
  });

  it("resolves dynamic custom leaf extensions", () => {
    const registry = new LeafRegistry();
    registry.register({
      type: "threejs-viewer",
      name: "3D Asset Viewer",
      extensions: [".gltf", ".glb", ".obj"],
      component: () => null,
      dataMode: "binary",
    });

    expect(registry.leafTypeForPath("model.gltf")).toBe("threejs-viewer");
    expect(registry.leafTypeForPath("path/to/asset.glb")).toBe(
      "threejs-viewer",
    );
    expect(registry.leafTypeForPath("mesh.obj")).toBe("threejs-viewer");
    expect(registry.leafTypeForPath("note.md")).toBeNull();
  });

  it("unregisters all leaves for a specific plugin on disable", () => {
    const registry = new LeafRegistry();
    registry.register({
      type: "plugin-a-leaf1",
      name: "Leaf 1",
      extensions: [".ext1"],
      component: () => null,
      pluginId: "plugin-a",
    });
    registry.register({
      type: "plugin-a-leaf2",
      name: "Leaf 2",
      extensions: [".ext2"],
      component: () => null,
      pluginId: "plugin-a",
    });
    registry.register({
      type: "plugin-b-leaf",
      name: "Leaf B",
      extensions: [".extb"],
      component: () => null,
      pluginId: "plugin-b",
    });

    expect(registry.get("plugin-a-leaf1")).toBeDefined();
    expect(registry.get("plugin-a-leaf2")).toBeDefined();
    expect(registry.get("plugin-b-leaf")).toBeDefined();

    registry.unregisterPluginLeaves("plugin-a");

    expect(registry.get("plugin-a-leaf1")).toBeUndefined();
    expect(registry.get("plugin-a-leaf2")).toBeUndefined();
    expect(registry.get("plugin-b-leaf")).toBeDefined();
  });
});
