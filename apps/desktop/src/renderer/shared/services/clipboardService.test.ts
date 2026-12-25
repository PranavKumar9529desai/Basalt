import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";

const platformClipboard = {
  readText: vi.fn(),
  writeText: vi.fn(),
  writeHtml: vi.fn(),
  readPayload: vi.fn(),
  readImage: vi.fn(),
  writeImage: vi.fn(),
};

vi.mock("@workspace/platform", () => ({
  createClipboard: () => platformClipboard,
}));

vi.mock("../session/bootTransport", () => ({
  getSharedEndpoints: () => ({}),
}));

describe("createClipboardService OS reads stay off the permission-gated web API", () => {
  let navReadText: Mock;
  let navRead: Mock;

  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    for (const fn of Object.values(platformClipboard)) fn.mockReset();
    navReadText = vi.fn();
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

  async function makeService(onPayloadRead?: (payload: unknown) => void) {
    const { createClipboardService } = await import("./clipboardService");
    return createClipboardService({
      getEndpoints: () => ({} as never),
      onPayloadRead,
    });
  }

  it("readText resolves empty instead of prompting (paste-command regression)", async () => {
    platformClipboard.readText.mockResolvedValue("");
    const service = await makeService();

    await expect(service.readText()).resolves.toBe("");
    expect(navReadText).not.toHaveBeenCalled();
  });

  it("readText returns the host value", async () => {
    platformClipboard.readText.mockResolvedValue("from host");
    const service = await makeService();

    await expect(service.readText()).resolves.toBe("from host");
    expect(navReadText).not.toHaveBeenCalled();
  });

  it("readImage maps encoded image + MIME from the host without touching navigator.clipboard.read", async () => {
    platformClipboard.readImage.mockResolvedValue({
      data: new Uint8Array([1, 2, 3, 4]),
      mime: "image/png",
    });
    const service = await makeService();

    await expect(service.readImage()).resolves.toEqual({
      kind: "encoded",
      data: new Uint8Array([1, 2, 3, 4]),
      mime: "image/png",
    });
    expect(navRead).not.toHaveBeenCalled();
  });

  it("readImage returns null for a text-only clipboard without prompting", async () => {
    platformClipboard.readImage.mockResolvedValue(null);
    const service = await makeService();

    await expect(service.readImage()).resolves.toBeNull();
    expect(navRead).not.toHaveBeenCalled();
  });

  it("writeImage forwards the bytes to the host", async () => {
    const service = await makeService();
    await service.writeImage(new Uint8Array([9, 8, 7]));

    expect(platformClipboard.writeImage).toHaveBeenCalledWith(new Uint8Array([9, 8, 7]));
  });

  it("invokes onPayloadRead while active and stops after dispose", async () => {
    const payload = { text: "hi", html: null, rtf: null, files: [], hasImage: false };
    platformClipboard.readPayload.mockResolvedValue(payload);
    const onPayloadRead = vi.fn();
    const service = await makeService(onPayloadRead);

    await expect(service.readPayload()).resolves.toEqual(payload);
    expect(onPayloadRead).toHaveBeenCalledWith(payload);

    onPayloadRead.mockClear();
    service.dispose();
    await service.readPayload();
    expect(onPayloadRead).not.toHaveBeenCalled();
  });
});
