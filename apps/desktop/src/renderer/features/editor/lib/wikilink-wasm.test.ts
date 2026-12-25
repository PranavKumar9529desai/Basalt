import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorWasmRuntimeLike } from "./frontmatter-wasm";

const mocks = vi.hoisted(() => ({
  editorWasmExports: vi.fn(),
  getEditorWasmRuntime: vi.fn(),
  initFrontmatterWasm: vi.fn(async () => {}),
  createSubpathRecognizer: vi.fn(),
  setHostSubpathResolver: vi.fn(),
}));

vi.mock("./frontmatter-wasm", () => ({
  editorWasmExports: mocks.editorWasmExports,
  getEditorWasmRuntime: mocks.getEditorWasmRuntime,
  initFrontmatterWasm: mocks.initFrontmatterWasm,
}));

vi.mock("@workspace/editor/live-preview", () => ({
  createSubpathRecognizer: mocks.createSubpathRecognizer,
  setHostSubpathResolver: mocks.setHostSubpathResolver,
}));

function makeRuntime(loader: () => Promise<unknown>): EditorWasmRuntimeLike {
  let loaded: unknown = null;
  let inflight: Promise<unknown> | null = null;
  const installers = new Set<(exports: unknown) => void>();
  return {
    get exports() {
      return loaded;
    },
    async ensureLoaded() {
      if (loaded !== null) return loaded;
      if (inflight) return inflight;
      inflight = loader().then((ex) => {
        loaded = ex;
        inflight = null;
        for (const fn of installers) fn(loaded);
        return loaded;
      });
      return inflight;
    },
    reset() {
      loaded = null;
      inflight = null;
    },
    registerLinkRulesInstaller(fn) {
      installers.add(fn);
      if (loaded !== null) fn(loaded);
      return { dispose: () => installers.delete(fn) };
    },
  };
}

describe("wikilink-wasm", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.editorWasmExports.mockReset();
    mocks.getEditorWasmRuntime.mockReset();
    mocks.initFrontmatterWasm.mockReset().mockResolvedValue(undefined);
    mocks.createSubpathRecognizer.mockReset();
    mocks.setHostSubpathResolver.mockReset();
  });

  it("registers and re-runs link rules on the host WasmRuntimeService across recovery", async () => {
    const first = { generation: 1 };
    const second = { generation: 2 };
    let attempt = 0;
    const runtime = makeRuntime(async () => {
      attempt += 1;
      return attempt === 1 ? first : second;
    });
    const { installSubpathResolver } = await import("./wikilink-wasm");
    const installed: unknown[] = [];
    const sub = installSubpathResolver(
      (exports) => {
        installed.push(exports);
      },
      runtime,
    );

    await runtime.ensureLoaded();
    expect(installed).toEqual([first]);

    runtime.reset();
    await runtime.ensureLoaded();
    expect(installed).toEqual([first, second]);

    sub.dispose();
    runtime.reset();
    await runtime.ensureLoaded();
    expect(installed).toEqual([first, second]);
  });

  it("installs immediately when the host runtime is already ready", async () => {
    const loaded = { generation: 1 };
    const runtime = makeRuntime(async () => loaded);
    await runtime.ensureLoaded();

    const { installSubpathResolver } = await import("./wikilink-wasm");
    const install = vi.fn();
    installSubpathResolver(install, runtime);

    expect(install).toHaveBeenCalledTimes(1);
    expect(install).toHaveBeenCalledWith(loaded);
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
