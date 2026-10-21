import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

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

describe("clipboardService OS reads stay off the permission-gated web API", () => {
  let navReadText: Mock;
  let navRead: Mock;

  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    // An OS screenshot: the Tauri plugin rejects text reads, and the web
    // clipboard is permission-gated in Chromium (CEF pops the allow bubble).
    navReadText = vi.fn().mockRejectedValue(IMAGE_ONLY_CLIPBOARD_ERROR);
    navRead = vi.fn();
    vi.stubGlobal("navigator", {
      ...window.navigator,
      clipboard: {
        readText: navReadText,
        writeText: vi.fn(),
        read: navRead,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("readText resolves empty instead of prompting (paste-command regression)", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
    vi.mocked(plugin.readText).mockRejectedValue(IMAGE_ONLY_CLIPBOARD_ERROR);

    await expect(clipboardService.readText()).resolves.toBe("");
    expect(navReadText).not.toHaveBeenCalled();
  });

  it("readText uses the plugin when it succeeds", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
    vi.mocked(plugin.readText).mockResolvedValue("from plugin");

    await expect(clipboardService.readText()).resolves.toBe("from plugin");
    expect(navReadText).not.toHaveBeenCalled();
  });

  it("readImage returns RGBA + dimensions from the plugin without touching navigator.clipboard.read", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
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
    expect(navRead).not.toHaveBeenCalled();
  });

  it("readImage returns null for a text-only clipboard without prompting", async () => {
    const { clipboardService } = await import("./clipboardService");
    const plugin = await import("@tauri-apps/plugin-clipboard-manager");
    vi.mocked(plugin.readImage).mockRejectedValue(IMAGE_ONLY_CLIPBOARD_ERROR);

    await expect(clipboardService.readImage()).resolves.toBeNull();
    expect(navRead).not.toHaveBeenCalled();
  });
});
