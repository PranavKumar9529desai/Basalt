import { describe, expect, it } from "vitest";

import {
  ASSET_FORMATS,
  VAULT_COMPOUND_FORMATS,
  extensionOf,
} from "@workspace/utils";
import {
  assetMimeType,
  assetSurface,
  classifyMediaExtension,
  isInAppAsset,
  ASSET_VIEW_EXTENSIONS,
} from "./media";

/**
 * The table is generated from the Rust capability table, so these pin the two
 * invariants the app relies on: kind and surface are independent, and the
 * registry list is exactly the in-app set no other leaf owns.
 */
describe("asset format table", () => {
  it("classifies kinds independently of surface", () => {
    expect(classifyMediaExtension("PNG")).toBe("image");
    expect(classifyMediaExtension("jpg")).toBe("image");
    expect(classifyMediaExtension("mp4")).toBe("video");
    expect(classifyMediaExtension("flac")).toBe("audio");
    expect(classifyMediaExtension("pdf")).toBe("pdf");
    expect(classifyMediaExtension("docx")).toBe("document");
    expect(classifyMediaExtension("zip")).toBe("other");
  });

  it("sends formats this renderer cannot decode to the OS", () => {
    // Containers Chromium does not demux (measured in the running app).
    expect(assetSurface("avi")).toBe("system");
    expect(assetSurface("flv")).toBe("system");
    expect(assetSurface("wmv")).toBe("system");
    expect(assetSurface("wma")).toBe("system");
    // No decoder in Chromium.
    expect(assetSurface("tiff")).toBe("system");
    expect(assetSurface("heic")).toBe("system");
    // Unknown extensions never claim a surface.
    expect(assetSurface("zip")).toBe("system");
  });

  it("claims the formats it can actually render", () => {
    for (const ext of [
      "png",
      "jpg",
      "jpeg",
      "gif",
      "webp",
      "avif",
      "svg",
      "bmp",
      "ico",
    ]) {
      expect(assetSurface(ext)).toBe("in-app");
      expect(classifyMediaExtension(ext)).toBe("image");
    }
    for (const ext of ["mp3", "wav", "flac", "ogg", "oga", "opus", "m4a", "aac"]) {
      expect(assetSurface(ext)).toBe("in-app");
      expect(classifyMediaExtension(ext)).toBe("audio");
    }
    // H.264/AAC are decoded by this renderer, so MP4-family video stays in-app.
    for (const ext of ["webm", "mp4", "mov", "m4v", "mkv"]) {
      expect(assetSurface(ext)).toBe("in-app");
      expect(classifyMediaExtension(ext)).toBe("video");
    }
  });

  it("is case-insensitive on the extension", () => {
    expect(assetSurface("PNG")).toBe("in-app");
    expect(isInAppAsset("notes/Photo.WEBP")).toBe(true);
    expect(assetMimeType("Png")).toBe("image/png");
  });

  it("resolves paths, not just bare extensions", () => {
    expect(isInAppAsset("attachments/deep/photo.webp")).toBe(true);
    expect(isInAppAsset("attachments/deep/clip.mp4")).toBe(true);
    expect(isInAppAsset("attachments/deep/clip.avi")).toBe(false);
    expect(isInAppAsset("noext")).toBe(false);
    expect(assetMimeType("unknown")).toBe("application/octet-stream");
  });

  it("resolves vault capabilities from the generated table", () => {
    const capsFor = (path: string) => {
      const lower = path.toLowerCase();
      const compound = VAULT_COMPOUND_FORMATS.find((row) =>
        lower.endsWith(row.suffix),
      );
      return compound?.capabilities ?? ASSET_FORMATS[extensionOf(path)]?.capabilities;
    };
    const note = {
      inGraph: true,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: true,
    };
    for (const path of [
      "note.md",
      "schedule.calendar.md",
      "board.kanban.md",
      "sketch.excalidraw.md",
      "board.canvas",
    ]) {
      expect(capsFor(path)).toEqual(note);
    }
    expect(capsFor("Projects.base")).toEqual({
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: true,
      inFulltext: false,
    });
    expect(capsFor("paper.pdf")).toEqual({
      inGraph: false,
      inSwitcher: true,
      inLinkSuggest: false,
      inFulltext: true,
    });
    expect(capsFor("letter.docx")).toEqual(capsFor("paper.pdf"));
    expect(capsFor("photo.png")?.inSwitcher).toBe(false);
    expect(capsFor("archive.zip")).toBeUndefined();
  });

  it("keeps the registry list identical to the leaf-unowned in-app set", () => {
    const inApp = Object.entries(ASSET_FORMATS)
      .filter(([, entry]) => entry.surface === "in-app" && entry.leafKind === null)
      .map(([ext]) => ext)
      .sort();
    expect([...ASSET_VIEW_EXTENSIONS].sort()).toEqual(
      inApp.map((ext) => `.${ext}`),
    );
    expect(new Set(ASSET_VIEW_EXTENSIONS).size).toBe(
      ASSET_VIEW_EXTENSIONS.length,
    );
    for (const ext of ASSET_VIEW_EXTENSIONS) {
      expect(ext).toBe(ext.toLowerCase());
      expect(ext.startsWith(".")).toBe(true);
    }
  });
});
