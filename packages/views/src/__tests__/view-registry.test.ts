import { describe, expect, it } from "vitest";
import { ViewRegistry } from "../registry/view-registry";

describe("ViewRegistry", () => {
  it("registers and retrieves views", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "canvas",
      name: "Canvas",
      placement: "both",
      extensions: [".canvas"],
      component: () => null,
      dataMode: "text",
      pluginId: "com.example.canvas",
    });

    const view = registry.get("canvas");
    expect(view).toBeDefined();
    expect(view?.name).toBe("Canvas");
    expect(view?.pluginId).toBe("com.example.canvas");
    expect(view?.placement).toBe("both");
  });

  it("resolves dynamic view extensions by longest match", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      component: () => null,
    });
    registry.register({
      type: "drawing",
      name: "Drawing",
      extensions: [".excalidraw.md", ".excalidraw"],
      component: () => null,
    });
    registry.register({
      type: "threejs-viewer",
      name: "3D Asset Viewer",
      extensions: [".gltf", ".glb", ".obj"],
      component: () => null,
      dataMode: "binary",
    });

    expect(registry.viewTypeForPath("note.md")).toBe("markdown");
    expect(registry.viewTypeForPath("diagram.excalidraw.md")).toBe("drawing");
    expect(registry.viewTypeForPath("diagram.excalidraw")).toBe("drawing");
    expect(registry.viewTypeForPath("model.gltf")).toBe("threejs-viewer");
    expect(registry.viewTypeForPath("path/to/asset.glb")).toBe("threejs-viewer");
    expect(registry.viewTypeForPath("unknown.xyz")).toBeNull();
  });

  it("filters views by side and placement", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "file-explorer",
      name: "Files",
      placement: "dock",
      side: "left",
      component: () => null,
    });
    registry.register({
      type: "backlinks",
      name: "Backlinks",
      placement: "dock",
      side: "right",
      component: () => null,
    });
    registry.register({
      type: "markdown",
      name: "Markdown",
      placement: "pane",
      extensions: [".md"],
      component: () => null,
    });
    registry.register({
      type: "calendar",
      name: "Calendar",
      placement: "both",
      side: "right",
      extensions: [".calendar.md"],
      component: () => null,
    });

    expect(registry.getBySide("left").map((v) => v.type)).toEqual([
      "file-explorer",
    ]);
    expect(registry.getBySide("right").map((v) => v.type)).toEqual([
      "backlinks",
      "calendar",
    ]);
    expect(registry.getByPlacement("pane").map((v) => v.type)).toEqual([
      "markdown",
      "calendar",
    ]);
    expect(registry.getByPlacement("dock").map((v) => v.type)).toEqual([
      "file-explorer",
      "backlinks",
      "calendar",
    ]);
  });

  it("unregisters all views for a specific plugin on disable", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "plugin-a-view1",
      name: "View 1",
      component: () => null,
      pluginId: "plugin-a",
    });
    registry.register({
      type: "plugin-a-view2",
      name: "View 2",
      component: () => null,
      pluginId: "plugin-a",
    });
    registry.register({
      type: "plugin-b-view",
      name: "View B",
      component: () => null,
      pluginId: "plugin-b",
    });

    expect(registry.get("plugin-a-view1")).toBeDefined();
    expect(registry.get("plugin-a-view2")).toBeDefined();
    expect(registry.get("plugin-b-view")).toBeDefined();

    registry.unregisterPluginViews("plugin-a");

    expect(registry.get("plugin-a-view1")).toBeUndefined();
    expect(registry.get("plugin-a-view2")).toBeUndefined();
    expect(registry.get("plugin-b-view")).toBeDefined();
  });

  it("notifies subscribers on change", () => {
    const registry = new ViewRegistry();
    let calls = 0;
    const unsub = registry.subscribe(() => {
      calls += 1;
    });

    registry.register({
      type: "test",
      name: "Test",
      component: () => null,
    });
    expect(calls).toBe(1);

    registry.unregister("test");
    expect(calls).toBe(2);

    unsub();
    registry.register({
      type: "test2",
      name: "Test 2",
      component: () => null,
    });
    expect(calls).toBe(2);
  });
});
