import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClipboardService } from "./clipboardService";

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

/**
 * Tests for the typed (in-memory) clipboard semantics + OS-text/typed
 * coupling. System-clipboard calls are mocked — the real IPC path needs
 * a running Tauri app and is exercised by the manual checklist.
 */
describe("clipboardService typed store", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function freshService(): Promise<{
    svc: ClipboardService;
    keys: typeof CLIPBOARD_KEYS;
  }> {
    const { clipboardService, CLIPBOARD_KEYS } =
      await import("./clipboardService");
    clipboardService.clearAllTyped();
    return { svc: clipboardService, keys: CLIPBOARD_KEYS };
  }

  it("stores and reads typed entries", async () => {
    const { svc, keys } = await freshService();
    svc.writeTyped(keys.VAULT_FILES, {
      operation: "cut",
      paths: ["a.md", "b.md"],
    });
    expect(svc.readTyped(keys.VAULT_FILES)).toEqual({
      operation: "cut",
      paths: ["a.md", "b.md"],
    });
    expect(svc.hasTyped(keys.VAULT_FILES)).toBe(true);
  });

  it("single-slot semantics: writing a new key clears the previous one", async () => {
    const { svc, keys } = await freshService();
    svc.writeTyped(keys.VAULT_FILES, { operation: "cut", paths: ["a.md"] });
    svc.writeTyped(keys.CANVAS_NODES, { snapshot: [] });
    expect(svc.hasTyped(keys.VAULT_FILES)).toBe(false);
    expect(svc.hasTyped(keys.CANVAS_NODES)).toBe(true);
  });

  it("clearTyped removes only the given key", async () => {
    const { svc, keys } = await freshService();
    svc.writeTyped(keys.VAULT_FILES, { operation: "cut", paths: ["a.md"] });
    svc.writeTyped(keys.EDITOR_SELECTION, { text: "x" });
    svc.clearTyped(keys.VAULT_FILES);
    expect(svc.hasTyped(keys.VAULT_FILES)).toBe(false);
    expect(svc.hasTyped(keys.EDITOR_SELECTION)).toBe(true);
  });

  it("clearAllTyped empties the store", async () => {
    const { svc, keys } = await freshService();
    svc.writeTyped(keys.VAULT_FILES, { operation: "cut", paths: ["a.md"] });
    svc.clearAllTyped();
    expect(svc.hasTyped(keys.VAULT_FILES)).toBe(false);
  });

  it("a genuine document copy event invalidates typed state", async () => {
    const { svc, keys } = await freshService();
    svc.writeTyped(keys.VAULT_FILES, { operation: "cut", paths: ["a.md"] });
    document.dispatchEvent(new Event("copy"));
    expect(svc.hasTyped(keys.VAULT_FILES)).toBe(false);
  });
});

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
