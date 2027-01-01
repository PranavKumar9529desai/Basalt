import { describe, expect, it } from "vitest";
import { defaultNavigationFor, ViewRegistry } from "./ViewRegistry";

describe("ViewRegistry", () => {
  it("resolves navigation defaults from the view type", () => {
    const registry = new ViewRegistry();
    registry.register({ type: "markdown", name: "Markdown" });
    registry.register({
      type: "canvas",
      title: "Canvas",
      extensions: [".canvas"],
    });
    registry.register({ type: "file-explorer", title: "Files" });
    registry.register({ type: "backlinks", title: "Backlinks" });

    expect(registry.get("markdown")?.navigation).toBe(true);
    expect(registry.get("canvas")?.navigation).toBe(true);
    expect(registry.get("file-explorer")?.navigation).toBe(false);
    expect(registry.get("backlinks")?.navigation).toBe(false);
    expect(defaultNavigationFor("graph")).toBe(true);
    expect(defaultNavigationFor("outline")).toBe(false);
    // Tool views leave the active note target alone when focused.
    expect(defaultNavigationFor("recent-files")).toBe(false);
    expect(defaultNavigationFor("editor-lens")).toBe(false);
    expect(defaultNavigationFor("empty")).toBe(false);
    // The right-dock mini calendar is a tool view; the calendar leaf navigates.
    expect(defaultNavigationFor("daily-calendar")).toBe(false);
    expect(defaultNavigationFor("calendar")).toBe(true);
  });

  it("honors an explicit navigation flag and falls back for titles", () => {
    const registry = new ViewRegistry();
    registry.register({ type: "canvas", navigation: false });
    registry.register({ type: "markdown", name: "Note" });

    expect(registry.isNavigation("canvas")).toBe(false);
    expect(registry.get("canvas")?.title).toBe("canvas");
    expect(registry.get("markdown")?.title).toBe("Note");
    expect(registry.get("markdown")?.name).toBe("Note");
    expect(registry.isNavigation("missing")).toBe(true);
    expect(registry.getTitle("markdown")).toBe("Note");
    expect(registry.getTitle("missing")).toBeUndefined();
  });

  it("resolves canonical glyphs only", () => {
    const registry = new ViewRegistry();
    registry.register({ type: "folder", glyph: "folder" });
    registry.register({ type: "search", glyph: "search" });
    registry.register({ type: "canvas" });

    expect(registry.getIcon("folder")).toBe("folder");
    expect(registry.getIcon("search")).toBe("search");
    expect(registry.get("search")?.glyph).toBe("search");
    expect(registry.getIcon("canvas")).toBeUndefined();
    expect(registry.getIcon("missing")).toBeUndefined();
  });

  it("tracks registrations with disposable handles", () => {
    const registry = new ViewRegistry();
    const handle = registry.register({ type: "markdown", title: "Markdown" });
    expect(registry.has("markdown")).toBe(true);
    expect(registry.getAll().map((view) => view.type)).toEqual(["markdown"]);

    handle.dispose();
    expect(registry.has("markdown")).toBe(false);

    const first = registry.register({ type: "canvas", title: "Old" });
    registry.register({ type: "canvas", title: "New" });
    first.dispose();
    expect(registry.get("canvas")?.title).toBe("New");
  });

  it("resolves a path by the longest claimed extension", () => {
    const registry = new ViewRegistry();
    registry.register({ type: "markdown", extensions: [".md"] });
    registry.register({ type: "kanban", extensions: [".kanban.md"] });

    expect(registry.viewTypeForPath("Board.kanban.md")).toBe("kanban");
    expect(registry.viewTypeForPath("notes/a.md")).toBe("markdown");
    expect(registry.viewTypeForPath("image.png")).toBeNull();
  });

  it("resolves leaf icons from the one registered descriptor identity", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "markdown",
      glyph: "file-text",
      extensions: [".md", ".markdown"],
      dataMode: "text",
    });
    registry.register({
      type: "kanban",
      glyph: "kanban",
      extensions: [".kanban.md", ".kanban"],
      dataMode: "text",
    });
    registry.register({
      type: "canvas",
      glyph: "layout-dashboard",
      extensions: [".canvas"],
      dataMode: "text",
    });
    registry.register({
      type: "base",
      glyph: "table",
      extensions: [".base"],
      dataMode: "text",
    });
    registry.register({
      type: "calendar",
      glyph: "calendar-range",
      extensions: [".calendar.md"],
      dataMode: "text",
    });
    registry.register({
      type: "asset",
      glyph: "photo",
      extensions: [".pdf", ".png"],
      dataMode: "binary",
    });

    expect(registry.getIconForPath("Board.kanban.md")).toBe("kanban");
    expect(registry.getIconForPath("board.canvas")).toBe("layout-dashboard");
    expect(registry.getIconForPath("Projects.base")).toBe("table");
    expect(registry.getIconForPath("plan.calendar.md")).toBe("calendar-range");
    expect(registry.getIconForPath("paper.pdf")).toBe("file-pdf");
    expect(registry.getIconForPath("spec.docx")).toBe("file-word");
    expect(registry.getIconForPath("photo.png")).toBe("photo");
    expect(registry.getIconForPath("board.md", "kanban")).toBe("kanban");
    expect(registry.getIconForPath("notes/a.md")).toBe("file-text");
    expect(registry.getIconForPath("unknown.bin")).toBe("file-text");
  });

  it("filters views by side and placement", () => {
    const registry = new ViewRegistry();
    registry.register({ type: "file-explorer", placement: "dock", side: "left" });
    registry.register({ type: "backlinks", placement: "dock", side: "right" });
    registry.register({
      type: "markdown",
      placement: "pane",
      extensions: [".md"],
      dataMode: "text",
    });
    registry.register({
      type: "calendar",
      placement: "both",
      side: "right",
      extensions: [".calendar.md"],
      dataMode: "text",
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
    registry.register({ type: "plugin-a-view1", pluginId: "plugin-a" });
    registry.register({ type: "plugin-a-view2", pluginId: "plugin-a" });
    registry.register({ type: "plugin-b-view", pluginId: "plugin-b" });

    registry.unregisterPluginViews("plugin-a");

    expect(registry.get("plugin-a-view1")).toBeUndefined();
    expect(registry.get("plugin-a-view2")).toBeUndefined();
    expect(registry.get("plugin-b-view")).toBeDefined();
  });

  it("routes binary content to a binary-mode view and everything else to the OS", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "asset",
      extensions: [".png"],
      dataMode: "binary",
    });
    registry.register({
      type: "markdown",
      extensions: [".md"],
      dataMode: "text",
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
      extensions: [".md"],
      dataMode: "text",
    });
    registry.register({
      type: "plugin-md",
      extensions: [".md"],
      dataMode: "text",
      priority: "default",
      pluginId: "com.example.md",
    });
    registry.register({ type: "other" });

    // A plugin pane view at "default" priority beats the builtin on the
    // same extension even though "markdown" sorts first alphabetically.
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
      extensions: [".md"],
      dataMode: "text",
    });
    registry.register({
      type: "plugin-sketch",
      extensions: [".Tldraw", " drawio "],
      dataMode: "text",
      pluginId: "com.example.sketch",
    });
    registry.register({
      type: "plugin-panel",
      pluginId: "com.example.sketch",
    });

    expect(registry.pluginLeafExtensions()).toEqual(["drawio", "tldraw"]);

    registry.unregister("plugin-sketch");
    expect(registry.pluginLeafExtensions()).toEqual([]);
  });

  it("ignores an association whose view is not registered", () => {
    const registry = new ViewRegistry();
    registry.register({
      type: "markdown",
      extensions: [".md"],
      dataMode: "text",
    });

    expect(
      registry.resolve("x.md", { document: null, content: "text" }, { "x.md": "ghost" }),
    ).toEqual({ kind: "view", type: "markdown" });
  });

  it("notifies subscribers and clears everything on dispose", () => {
    const registry = new ViewRegistry();
    const seen: string[] = [];
    const off = registry.subscribe(() => seen.push("change"));

    registry.register({ type: "markdown" });
    registry.unregister("markdown");
    off();
    registry.register({ type: "canvas" });
    expect(seen).toEqual(["change", "change"]);

    registry.dispose();
    expect(registry.getAll()).toEqual([]);
    expect(registry.has("canvas")).toBe(false);
  });

  it("registers native BasaltView descriptors with single-source metadata", () => {
    const registry = new ViewRegistry();
    const createView = () => ({
      type: "native-note",
      mount() {},
      dispose() {},
    });

    registry.register({
      type: "native-note",
      name: "Native Note",
      glyph: "file-text",
      placement: "pane",
      extensions: [".nmd"],
      dataMode: "text",
      createView,
    });
    registry.register({
      type: "legacy-panel",
      name: "Legacy Panel",
    });

    const resolved = registry.get("native-note");
    expect(resolved?.createView).toBe(createView);
    expect(resolved?.title).toBe("Native Note");
    expect(resolved?.glyph).toBe("file-text");
    expect(resolved?.navigation).toBe(true);
    expect(registry.isNative("native-note")).toBe(true);
    expect(registry.isNative("legacy-panel")).toBe(false);
    expect(registry.isNative("missing")).toBe(false);
    expect(registry.viewTypeForPath("demo.nmd")).toBe("native-note");
  });
});
