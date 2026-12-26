import { describe, expect, it, vi } from "vitest";
import type { ViewServices } from "@workspace/app-api";
import { linkSurfaceConfig } from "./linkSurface";

vi.mock("../wikilink-wasm", () => ({
  resolveSubpathSync: () => null,
  scanDocumentItemsSync: () => ({ items: [] }),
}));

vi.mock("./registry", () => ({
  getEditorControllerRegistry: () => null,
}));

/** Fake services whose answers encode the source path they were scoped to,
 *  so the test reads the scoping from observable output, not call counts. */
function services(): ViewServices {
  return {
    openNote: vi.fn(),
    revealFolder: vi.fn(),
    resolveAsset: (target: string, sourcePath?: string) =>
      sourcePath ? `asset:///${sourcePath}/${target}` : null,
    getDrawingSvg: async (path: string, sourcePath?: string) =>
      sourcePath ? `<svg data-source="${sourcePath}">${path}</svg>` : null,
    findLinkTarget: (name: string, sourcePath?: string) =>
      sourcePath === "notes/source.md" && name === "photo.png"
        ? {
            path: "notes/photo.png",
            name: "photo.png",
            type: "note" as const,
            leafKind: "drawing" as const,
          }
        : sourcePath === "notes/embedded.md" && name === "photo.png"
          ? {
              path: "notes/embedded/photo.png",
              name: "photo.png",
              type: "folder" as const,
            }
          : undefined,
  } as unknown as ViewServices;
}

describe("linkSurfaceConfig", () => {
  it("scopes asset, drawing and target-kind resolution to the editing note", async () => {
    const config = linkSurfaceConfig(services(), () => "notes/source.md");

    expect(config.resolveAsset?.("photo.png")).toBe(
      "asset:///notes/source.md/photo.png",
    );
    expect(config.resolveLinkTargetKind?.("photo.png")).toBe("note");
    expect(config.findLinkTarget?.("photo.png")).toEqual({
      path: "notes/photo.png",
      name: "photo.png",
      type: "note",
      leafKind: "drawing",
    });
    expect(await config.getDrawingSvg?.("board.excalidraw")).toBe(
      '<svg data-source="notes/source.md">board.excalidraw</svg>',
    );
  });

  it("lets an embedded surface override the source path", () => {
    const config = linkSurfaceConfig(services(), () => "notes/source.md");
    expect(
      config.resolveAsset?.("photo.png", "notes/embedded.md"),
    ).toBe("asset:///notes/embedded.md/photo.png");
    expect(
      config.resolveLinkTargetKind?.("photo.png", "notes/embedded.md"),
    ).toBe("folder");
  });
});
