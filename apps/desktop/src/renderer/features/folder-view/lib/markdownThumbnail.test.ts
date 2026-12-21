// @vitest-environment jsdom
// Wiring seam: the folder thumbnail is a reading surface over one note, so it
// hands that note's path (and note-embed capabilities) to readingExtensions.
import { beforeEach, describe, expect, it, vi } from "vitest";

const readingExtensions = vi.hoisted(() =>
  vi.fn((_config?: unknown) => []),
);

vi.mock("@workspace/editor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@workspace/editor")>()),
  readingExtensions,
}));

import {
  clearMarkdownThumbnailStateCache,
  mountMarkdownThumbnail,
} from "./markdownThumbnail";

describe("mountMarkdownThumbnail source scoping", () => {
  beforeEach(() => {
    readingExtensions.mockClear();
    clearMarkdownThumbnailStateCache();
    // jsdom is not visual here: the frame budget scheduling needs a stub.
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
  });

  it("hands the rendered note path and note-embed capabilities to readingExtensions", () => {
    const findLinkTarget = vi.fn();
    const readNoteText = vi.fn(async () => null);
    const resolveAsset = vi.fn(() => null);
    const parent = document.createElement("div");

    const unmount = mountMarkdownThumbnail(parent, {
      doc: "![[./pic.png]]",
      cacheKey: "thumb-source-scope.md:1",
      sourcePath: "notes/Host.md",
      resolveAsset,
      findLinkTarget,
      readNoteText,
    });

    expect(readingExtensions).toHaveBeenCalledTimes(1);
    const config = readingExtensions.mock.calls[0]?.[0] as {
      thumbnail?: boolean;
      sourcePath?: () => string | null;
      findLinkTarget?: unknown;
      readNoteText?: unknown;
      resolveAsset?: unknown;
    };
    expect(config).toMatchObject({
      thumbnail: true,
      findLinkTarget,
      readNoteText,
      resolveAsset,
    });
    expect(config.sourcePath?.()).toBe("notes/Host.md");

    unmount();
  });
});
