import { describe, expect, it } from "vitest";

import { ASSET_FORMATS } from "./asset-formats.generated";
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
 * registry list is exactly the in-app set.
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
    // No H.264/AAC in the CEF distribution.
    expect(assetSurface("mp4")).toBe("system");
    expect(assetSurface("mov")).toBe("system");
    expect(assetSurface("m4a")).toBe("system");
    expect(assetSurface("aac")).toBe("system");
    // Containers Chromium does not demux.
    expect(assetSurface("mkv")).toBe("system");
    expect(assetSurface("avi")).toBe("system");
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
    for (const ext of ["mp3", "wav", "flac", "ogg", "oga", "opus"]) {
      expect(assetSurface(ext)).toBe("in-app");
      expect(classifyMediaExtension(ext)).toBe("audio");
    }
    expect(assetSurface("webm")).toBe("in-app");
  });

  it("is case-insensitive on the extension", () => {
    expect(assetSurface("PNG")).toBe("in-app");
    expect(isInAppAsset("notes/Photo.WEBP")).toBe(true);
    expect(assetMimeType("Png")).toBe("image/png");
  });

  it("resolves paths, not just bare extensions", () => {
    expect(isInAppAsset("attachments/deep/photo.webp")).toBe(true);
    expect(isInAppAsset("attachments/deep/clip.mp4")).toBe(false);
    expect(isInAppAsset("noext")).toBe(false);
    expect(assetMimeType("unknown")).toBe("application/octet-stream");
  });

  it("keeps the registry list identical to the in-app set", () => {
    const inApp = Object.entries(ASSET_FORMATS)
      .filter(([, entry]) => entry.surface === "in-app")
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
