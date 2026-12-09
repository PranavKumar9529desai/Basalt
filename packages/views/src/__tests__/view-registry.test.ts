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
      dataMode: "text",
      component: () => null,
    });
    registry.register({
      type: "drawing",
      name: "Drawing",
      extensions: [".excalidraw.md", ".excalidraw"],
      dataMode: "text",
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
      dataMode: "text",
      component: () => null,
    });
    registry.register({
      type: "calendar",
      name: "Calendar",
      placement: "both",
      side: "right",
      extensions: [".calendar.md"],
      dataMode: "text",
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

  it("routes binary content to a binary-mode view and everything else to the OS", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "asset",
      name: "Asset",
      extensions: [".png"],
      dataMode: "binary",
      component: () => null,
    });
    registry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      component: () => null,
    });

    expect(registry.resolve("photo.png", { document: null, content: "binary" })).toEqual({
      kind: "view",
      type: "asset",
    });
    expect(registry.resolve("note.json", { document: null, content: "text" })).toEqual({
      kind: "system",
    });
    expect(registry.resolve("x.md", { document: null, content: "binary" })).toEqual({
      kind: "system",
    });
  });

  it("ranks association over plugin default over core builtin", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      component: () => null,
    });
    registry.register({
      type: "plugin-md",
      name: "Plugin Markdown",
      extensions: [".md"],
      dataMode: "text",
      priority: "default",
      pluginId: "com.example.md",
      component: () => null,
    });
    registry.register({ type: "other", name: "Other", component: () => null });

    expect(registry.resolve("x.md", { document: null, content: "text" })).toEqual({
      kind: "view",
      type: "plugin-md",
    });
    expect(
      registry.resolve("x.md", { document: null, content: "text" }, { "*.md": "other" }),
    ).toEqual({ kind: "view", type: "other" });
  });

  it("collects normalized plugin leaf extensions only", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "core-md",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      component: () => null,
    });
    registry.register({
      type: "plugin-sketch",
      name: "Sketch",
      extensions: [".Tldraw", " drawio "],
      dataMode: "text",
      pluginId: "com.example.sketch",
      component: () => null,
    });
    registry.register({
      type: "plugin-panel",
      name: "Panel",
      pluginId: "com.example.sketch",
      component: () => null,
    });

    expect(registry.pluginLeafExtensions()).toEqual(["drawio", "tldraw"]);

    registry.unregister("plugin-sketch");
    expect(registry.pluginLeafExtensions()).toEqual([]);
  });

  it("ignores an association whose view is not registered", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "markdown",
      name: "Markdown",
      extensions: [".md"],
      dataMode: "text",
      component: () => null,
    });

    expect(
      registry.resolve("x.md", { document: null, content: "text" }, { "x.md": "ghost" }),
    ).toEqual({ kind: "view", type: "markdown" });
  });
});
