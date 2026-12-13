import { beforeAll, describe, expect, it } from "vitest";
import { viewRegistry } from "@workspace/views";
import { restoredViewType } from "./restoreViewType";

describe("restoredViewType", () => {
  beforeAll(() => {
    viewRegistry.register({
      type: "markdown",
      name: "Markdown",
      dataMode: "text",
      extensions: [".md"],
      component: () => null,
    });
    viewRegistry.register({
      type: "drawing",
      name: "Drawing",
      dataMode: "text",
      extensions: [".excalidraw"],
      component: () => null,
    });
    viewRegistry.register({
      type: "asset",
      name: "Asset",
      dataMode: "binary",
      extensions: [".png"],
      component: () => null,
    });
  });

  it("re-homes a persisted markdown tab for a media path to its claiming view", () => {
    expect(restoredViewType("photo.png", "markdown")).toBe("asset");
  });

  it("keeps a markdown tab for a note path, including the kanban override", () => {
    expect(restoredViewType("board.kanban.md", "markdown")).toBe("markdown");
  });

  it("never rewrites a non-markdown persisted view type", () => {
    expect(restoredViewType("note.md", "drawing")).toBe("drawing");
  });

  it("routes folder:// paths to the folder view regardless of the persisted type", () => {
    expect(restoredViewType("folder://projects", "base")).toBe("folder");
    expect(restoredViewType("folder://", "markdown")).toBe("folder");
  });

  it("keeps markdown when no view claims the path", () => {
    expect(restoredViewType("data.unknownext", "markdown")).toBe("markdown");
  });
});
