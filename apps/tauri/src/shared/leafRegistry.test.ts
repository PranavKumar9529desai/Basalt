import { describe, expect, it } from "vitest";
import { LeafRegistry } from "@workspace/views";

describe("LeafRegistry Dynamic Plugin Leaves (ADR-057)", () => {
  it("registers and resolves custom leaf extensions", () => {
    const registry = new LeafRegistry();
    registry.register({
      type: "threejs-viewer",
      name: "3D Asset Viewer",
      extensions: [".gltf", ".glb", ".obj"],
      component: () => null,
      dataMode: "binary",
      pluginId: "com.example.threejs",
    });

    expect(registry.get("threejs-viewer")).toBeDefined();
    expect(registry.leafTypeForPath("scene.gltf")).toBe("threejs-viewer");
    expect(registry.leafTypeForPath("avatar.glb")).toBe("threejs-viewer");
    expect(registry.leafTypeForPath("mesh.obj")).toBe("threejs-viewer");
  });

  it("registers a no-extension custom leaf (view-style, opens by type)", () => {
    const registry = new LeafRegistry();
    registry.register({
      type: "basalt.leaflab.dashboard",
      name: "Leaf Lab Dashboard",
      extensions: [],
      component: () => null,
      pluginId: "basalt.leaflab",
    });

    expect(registry.get("basalt.leaflab.dashboard")).toBeDefined();
    // A view-style plugin leaf binds no file extension, so it must never
    // grab a path — markdown and other files keep their own leaf types.
    expect(registry.leafTypeForPath("hello.md")).toBeNull();
    expect(registry.leafTypeForPath("note.txt")).toBeNull();
  });

  it("unregisters plugin leaves when disabled", () => {
    const registry = new LeafRegistry();
    registry.register({
      type: "tldraw",
      name: "TLDraw Canvas",
      extensions: [".tldraw"],
      component: () => null,
      pluginId: "com.example.tldraw",
    });

    expect(registry.leafTypeForPath("whiteboard.tldraw")).toBe("tldraw");
    registry.unregisterPluginLeaves("com.example.tldraw");
    expect(registry.leafTypeForPath("whiteboard.tldraw")).toBeNull();
  });
});
