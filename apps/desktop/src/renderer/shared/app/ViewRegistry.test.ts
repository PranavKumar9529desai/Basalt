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
    expect(defaultNavigationFor("assets")).toBe(false);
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

  it("resolves canonical glyphs and legacy string icons", () => {
    const registry = new ViewRegistry();
    registry.register({ type: "folder", glyph: "folder" });
    registry.register({ type: "search", icon: "search" });
    registry.register({ type: "canvas", icon: () => null });

    expect(registry.getIcon("folder")).toBe("folder");
    expect(registry.getIcon("search")).toBe("search");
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
});
