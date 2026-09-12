import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildImageFile,
  dispatchSyntheticImagePaste,
  handleDrawingPaste,
  hasNativePasteImage,
  hasPasteContent,
} from "./pasteImage";
import type { PastedImageData } from "@workspace/views";

// jsdom (30.x) has no DataTransfer or ClipboardEvent — substitute minimal
// no-op classes so the synthetic-paste path is exercised, and capture every
// constructed DataTransfer to assert on the injected File.
let createdTransfers: FakeDataTransfer[] = [];

class FakeDataTransfer {
  readonly items: { add: ReturnType<typeof vi.fn> } = { add: vi.fn() };

  constructor() {
    createdTransfers.push(this);
  }
}

class FakeClipboardEvent {
  readonly type: string;
  readonly clipboardData: FakeDataTransfer;

  constructor(
    type: string,
    init: { clipboardData?: FakeDataTransfer } = {},
  ) {
    this.type = type;
    this.clipboardData = init.clipboardData ?? new FakeDataTransfer();
  }
}

function imageEvent(): {
  clipboardData: {
    files: { type: string }[];
    items: { kind: string; type: string }[];
  };
} {
  return {
    clipboardData: {
      files: [{ type: "image/png" }],
      items: [],
    },
  };
}

function textOnlyEvent(): unknown {
  return {
    clipboardData: {
      files: [],
      items: [{ kind: "file", type: "text/plain" }],
    },
  };
}

describe("pasteImage guard helpers", () => {
  it("hasNativePasteImage is false for no event / no clipboardData", () => {
    expect(hasNativePasteImage(null)).toBe(false);
  });

  it("hasNativePasteImage detects an image file or item in the dataTransfer", () => {
    expect(hasNativePasteImage(imageEvent() as unknown as ClipboardEvent)).toBe(
      true,
    );
    expect(
      hasNativePasteImage({
        clipboardData: {
          files: [],
          items: [{ kind: "file", type: "image/jpeg" }],
        },
      } as unknown as ClipboardEvent),
    ).toBe(true);
  });

  it("hasNativePasteImage ignores text-only transfers", () => {
    expect(
      hasNativePasteImage(textOnlyEvent() as unknown as ClipboardEvent),
    ).toBe(false);
  });

  it("hasPasteContent is false for empty paste data", () => {
    expect(hasPasteContent(null)).toBe(false);
    expect(hasPasteContent(undefined)).toBe(false);
    expect(hasPasteContent({})).toBe(false);
  });

  it("hasPasteContent detects elements/files/text/spreadsheet", () => {
    expect(hasPasteContent({ text: "hello" })).toBe(true);
    expect(hasPasteContent({ elements: [{}] })).toBe(true);
    expect(hasPasteContent({ files: { id: { dataURL: "" } } })).toBe(true);
    expect(hasPasteContent({ spreadsheet: { columns: 0, rows: 0 } })).toBe(
      true,
    );
  });
});

describe("buildImageFile", () => {
  it("passes encoded bytes through with their MIME and a matching extension", async () => {
    const file = await buildImageFile({
      kind: "encoded",
      mime: "image/jpeg",
      data: new Uint8Array([1, 2, 3]),
    });
    expect(file instanceof File).toBe(true);
    expect(file.type).toBe("image/jpeg");
    expect(file.name).toBe("pasted-image.jpg");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3]),
    );
  });

  it("falls back to a png extension for unknown image MIMEs", async () => {
    const file = await buildImageFile({
      kind: "encoded",
      mime: "image/heic",
      data: new Uint8Array([1]),
    });
    expect(file.name).toBe("pasted-image.png");
  });
});

describe("dispatchSyntheticImagePaste", () => {
  beforeEach(() => {
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    createdTransfers = [];
    vi.spyOn(document, "dispatchEvent").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("dispatches a paste ClipboardEvent carrying the File on document", () => {
    const file = new File([new Uint8Array([4, 5, 6])], "pasted-image.png", {
      type: "image/png",
    });
    dispatchSyntheticImagePaste(file);

    expect(document.dispatchEvent).toHaveBeenCalledTimes(1);
    const event = vi.mocked(document.dispatchEvent).mock.calls[0]?.[0];
    expect(event.type).toBe("paste");
    expect(createdTransfers).toHaveLength(1);
    const injected = createdTransfers[0]!.items.add.mock.calls[0]?.[0] as File;
    expect(injected).toBe(file);
  });
});

describe("handleDrawingPaste", () => {
  beforeEach(() => {
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    createdTransfers = [];
    vi.spyOn(document, "dispatchEvent").mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lets Excalidraw proceed when the event already carries an image", async () => {
    const reader = vi.fn();
    const handled = await handleDrawingPaste({
      event: imageEvent() as unknown as ClipboardEvent,
      pasteData: {},
      readPasteImage: reader,
    });
    expect(handled).toBe(true);
    expect(reader).not.toHaveBeenCalled();
    expect(document.dispatchEvent).not.toHaveBeenCalled();
  });

  it("never hijacks pastes with real content (e.g. copied text)", async () => {
    const reader = vi.fn().mockResolvedValue({
      kind: "encoded",
      mime: "image/png",
      data: new Uint8Array([9]),
    });
    const handled = await handleDrawingPaste({
      event: null,
      pasteData: { text: "a wikilink [[note]]" },
      readPasteImage: reader,
    });
    expect(handled).toBe(true);
    expect(reader).not.toHaveBeenCalled();
    expect(document.dispatchEvent).not.toHaveBeenCalled();
  });

  it("proceeds (no dispatch) when no OS reader is injected", async () => {
    const handled = await handleDrawingPaste({
      event: null,
      pasteData: {},
      readPasteImage: undefined,
    });
    expect(handled).toBe(true);
    expect(document.dispatchEvent).not.toHaveBeenCalled();
  });

  it("proceeds (no dispatch) when the OS clipboard has no image", async () => {
    const reader = vi.fn().mockResolvedValue(null);
    const handled = await handleDrawingPaste({
      event: null,
      pasteData: {},
      readPasteImage: reader,
    });
    expect(handled).toBe(true);
    expect(document.dispatchEvent).not.toHaveBeenCalled();
  });

  it("re-injects an encoded OS image and suppresses Excalidraw's flow", async () => {
    const bytes = new Uint8Array([1, 0, 2, 0]);
    const reader = vi.fn().mockResolvedValue({
      kind: "encoded",
      mime: "image/png",
      data: bytes,
    } satisfies PastedImageData);

    const handled = await handleDrawingPaste({
      event: null,
      pasteData: {},
      readPasteImage: reader,
    });
    expect(handled).toBe(false);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(document.dispatchEvent).toHaveBeenCalledTimes(1);
    const injected = createdTransfers[0]!.items.add.mock.calls[0]?.[0] as File;
    expect(injected.type).toBe("image/png");
    expect(new Uint8Array(await injected.arrayBuffer())).toEqual(bytes);
  });
});