import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Tauri plugin is dynamically imported; mock it so the OS-read paths are
// testable in jsdom. Necessary for the image-only-clipboard regression test.
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  readText: vi.fn(),
  readImage: vi.fn(),
  writeText: vi.fn(),
  writeHtml: vi.fn(),
  writeImage: vi.fn(),
}));

const IMAGE_ONLY_CLIPBOARD_ERROR = new DOMException(
  "The clipboard contents were not available in the requested format or the clipboard is empty.",
  "NotAllowedError",
);

describe("clipboardService OS reads with an image-only clipboard", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    // Simulate an OS screenshot: the Tauri plugin rejects text reads, and the
    // web clipboard fallback has no text either.
    vi.stubGlobal("navigator", {
      ...window.navigator,
      clipboard: {
        readText: vi.fn().mockRejectedValue(IMAGE_ONLY_CLIPBOARD_ERROR),
        writeText: vi.fn(),
        read: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("readText resolves empty instead of rejecting (paste-command regression)", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
    vi.mocked(plugin.readText).mockRejectedValue(IMAGE_ONLY_CLIPBOARD_ERROR);

    await expect(clipboardService.readText()).resolves.toBe("");
  });

  it("readImage returns encoded bytes when the web clipboard yields an image", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
    vi.mocked(plugin.readText).mockRejectedValue(IMAGE_ONLY_CLIPBOARD_ERROR);
    const nav = navigator as unknown as {
      clipboard: {
        read: () => Promise<unknown[]>;
      };
    };
    vi.mocked(nav.clipboard.read).mockResolvedValue([
      {
        types: ["image/png"],
        getType: async (mime: string) =>
          new Blob([new Uint8Array([1, 2, 3])], { type: mime }),
      },
    ]);

    const image = await clipboardService.readImage();
    expect(image).toEqual({
      kind: "encoded",
      mime: "image/png",
      data: new Uint8Array([1, 2, 3]),
    });
  });

  it("readImage falls back to the plugin and returns RGBA + dimensions (Linux screenshot path)", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
    // Web clipboard exposes no image → plugin supplies raw RGBA.
    const nav = navigator as unknown as {
      clipboard: {
        read: () => Promise<unknown[]>;
      };
    };
    vi.mocked(nav.clipboard.read).mockResolvedValue([]);
    vi.mocked(plugin.readImage).mockResolvedValue({
      rgba: async () => new Uint8Array([1, 2, 3, 4]),
      size: async () => ({ width: 1, height: 1 }),
    } as never);

    const image = await clipboardService.readImage();
    expect(image).toEqual({
      kind: "rgba",
      data: new Uint8Array([1, 2, 3, 4]),
      width: 1,
      height: 1,
    });
  });
});
