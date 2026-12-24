// The link rules are an instance-bound adapter over the editor WASM. A boot
// failure or a trap-recovered instance reinstalls them, and an outline heading
// that cleans to nothing is skipped instead of inserted raw.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  editorWasmExports: vi.fn(),
  initFrontmatterWasm: vi.fn(async () => {}),
  onEditorWasmInit: vi.fn(),
  createSubpathRecognizer: vi.fn(),
  setHostSubpathResolver: vi.fn(),
}));

vi.mock("./frontmatter-wasm", () => ({
  editorWasmExports: mocks.editorWasmExports,
  initFrontmatterWasm: mocks.initFrontmatterWasm,
  onEditorWasmInit: mocks.onEditorWasmInit,
}));

vi.mock("@workspace/editor/live-preview", () => ({
  createSubpathRecognizer: mocks.createSubpathRecognizer,
  setHostSubpathResolver: mocks.setHostSubpathResolver,
}));

describe("wikilink-wasm", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.editorWasmExports.mockReset();
    mocks.initFrontmatterWasm.mockReset().mockResolvedValue(undefined);
    mocks.onEditorWasmInit.mockReset();
    mocks.createSubpathRecognizer.mockReset();
    mocks.setHostSubpathResolver.mockReset();
  });

  it("reinstalls the link rules after every successful WASM init", async () => {
    let listener: ((exports: unknown) => void) | undefined;
    mocks.onEditorWasmInit.mockImplementation((next: typeof listener) => {
      listener = next;
      return () => {};
    });
    mocks.editorWasmExports.mockReturnValue(null);

    const { installSubpathResolver } = await import("./wikilink-wasm");
    let installed: unknown;
    installSubpathResolver((exports) => {
      installed = exports;
    });
    // Boot has not produced an instance yet: nothing to install.
    expect(installed).toBeUndefined();

    const first = { generation: 1 };
    mocks.editorWasmExports.mockReturnValue(first);
    listener?.(first);
    expect(installed).toBe(first);

    // A trap dropped the instance; the next init produced a fresh one.
    const second = { generation: 2 };
    mocks.editorWasmExports.mockReturnValue(second);
    listener?.(second);
    expect(installed).toBe(second);
  });

  it("installs immediately when the instance is already loaded, once", async () => {
    const loaded = { generation: 1 };
    mocks.editorWasmExports.mockReturnValue(loaded);
    let subscriptions = 0;
    mocks.onEditorWasmInit.mockImplementation(() => {
      subscriptions += 1;
      return () => {};
    });

    const { installSubpathResolver } = await import("./wikilink-wasm");
    let installed: unknown;
    const install = (exports: unknown) => {
      installed = exports;
    };
    installSubpathResolver(install);
    installSubpathResolver(install);

    expect(installed).toBe(loaded);
    // One subscription for the module, not one per boot call.
    expect(subscriptions).toBe(1);
  });

  it("skips a heading whose cleaned link text is empty", async () => {
    mocks.editorWasmExports.mockReturnValue({});
    mocks.createSubpathRecognizer.mockReturnValue({
      resolve: () => null,
      scanOutline: () => ({
        headings: [
          { text: "###", level: 1, line: 1 },
          { text: "Keep me", level: 2, line: 2 },
        ],
        blocks: ["^kept"],
      }),
      scanDocumentItems: () => ({ items: [] }),
      headingLinkText: (raw: string) => (raw === "###" ? "" : raw),
    });

    const { scanNoteOutlineSync } = await import("./wikilink-wasm");
    expect(scanNoteOutlineSync("anything")).toEqual({
      headings: [{ text: "Keep me", level: 2, line: 2 }],
      blocks: ["^kept"],
    });
  });

  it("degrades to an empty outline when the recognizer is unavailable", async () => {
    mocks.editorWasmExports.mockReturnValue(null);
    const { scanNoteOutlineSync } = await import("./wikilink-wasm");
    expect(scanNoteOutlineSync("anything")).toEqual({
      headings: [],
      blocks: [],
    });
  });

  it("scans document items and degrades to an empty scan when unavailable", async () => {
    mocks.editorWasmExports.mockReturnValue({});
    mocks.createSubpathRecognizer.mockReturnValue({
      resolve: () => null,
      scanOutline: () => ({ headings: [], blocks: [] }),
      scanDocumentItems: (text: string) =>
        text.includes("#")
          ? { items: [{ kind: "heading", label: "Head", depth: 1, line: 1 }] }
          : { items: [] },
      headingLinkText: (raw: string) => raw,
    });
    const { scanDocumentItemsSync } = await import("./wikilink-wasm");
    expect(scanDocumentItemsSync("# Head\n")).toEqual({
      items: [{ kind: "heading", label: "Head", depth: 1, line: 1 }],
    });
    expect(scanDocumentItemsSync("plain\n")).toEqual({ items: [] });

    mocks.editorWasmExports.mockReturnValue(null);
    expect(scanDocumentItemsSync("# Head\n")).toEqual({ items: [] });
  });
});
