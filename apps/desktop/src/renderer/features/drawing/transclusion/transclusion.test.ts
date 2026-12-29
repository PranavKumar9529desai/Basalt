// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  createSubpathRecognizer,
  setHostSubpathResolver,
} from "@workspace/editor/live-preview";
import type { SubpathWasmExports } from "@workspace/editor/types";
import {
  extractSubpathContent,
  loadTransclusionContent,
  materializeTransclusionElementsForExport,
} from "./loader";
import {
  createTransclusionFrameElement,
  extractTransclusionFrames,
  formatTransclusionLink,
  parseTransclusionRef,
} from "./types";
import { mountTransclusionLayer } from "./transclusionLayer";

let wasmExports: SubpathWasmExports | null = null;

beforeAll(async () => {
  const artifact = [
    "apps/desktop/src/renderer/features/editor/components/frontmatter.wasm",
    "src/renderer/features/editor/components/frontmatter.wasm",
  ]
    .map((candidate) => resolve(process.cwd(), candidate))
    .find((candidate) => existsSync(candidate));
  if (!artifact) throw new Error("committed frontmatter.wasm not found");
  const { instance } = await WebAssembly.instantiate(
    readFileSync(artifact),
    {},
  );
  wasmExports = instance.exports as unknown as SubpathWasmExports;
});

beforeEach(() => {
  const recognizer = wasmExports ? createSubpathRecognizer(wasmExports) : null;
  setHostSubpathResolver(recognizer ? recognizer.resolve : null);
});

afterAll(() => {
  setHostSubpathResolver(null);
});

describe("transclusion/types", () => {
  it("parses ![[note]], ![[note#heading]], ![[note#^block|alias]], and basalt://transclude/ links", () => {
    expect(parseTransclusionRef("![[Architecture]]")).toEqual({
      notePath: "Architecture",
    });
    expect(parseTransclusionRef("![[docs/Spec.md#API Surface]]")).toEqual({
      notePath: "docs/Spec.md",
      subpath: "API Surface",
    });
    expect(parseTransclusionRef("![[Notes#^summary-id|Summary]]")).toEqual({
      notePath: "Notes",
      subpath: "^summary-id",
    });
    expect(parseTransclusionRef("basalt://transclude/Roadmap#Q4")).toEqual({
      notePath: "Roadmap",
      subpath: "Q4",
    });
  });

  it("rejects ordinary [[wiki]] links without the leading ! bang", () => {
    expect(parseTransclusionRef("[[Architecture]]")).toBeNull();
    expect(parseTransclusionRef("")).toBeNull();
  });

  it("serializes transclusion frames inside scene JSON as Obsidian-compatible rectangle elements", () => {
    const el = createTransclusionFrameElement({
      id: "frame-1",
      notePath: "specs/Design.md",
      subpath: "Goals",
      x: 40,
      y: 80,
      width: 360,
      height: 240,
    });

    const roundTripped = JSON.parse(JSON.stringify(el));
    expect(roundTripped.type).toBe("rectangle");
    expect(roundTripped.link).toBe("![[specs/Design.md#Goals]]");
    expect(roundTripped.customData).toEqual({
      transclusion: {
        notePath: "specs/Design.md",
        subpath: "Goals",
      },
    });

    const frames = extractTransclusionFrames([
      roundTripped,
      { ...roundTripped, id: "deleted-frame", isDeleted: true },
    ]);
    expect(frames).toEqual([
      {
        id: "frame-1",
        notePath: "specs/Design.md",
        subpath: "Goals",
        x: 40,
        y: 80,
        width: 360,
        height: 240,
      },
    ]);
  });

  it("formats transclusion link helper consistently", () => {
    expect(formatTransclusionLink({ notePath: "Note" })).toBe("![[Note]]");
    expect(
      formatTransclusionLink({ notePath: "Note", subpath: "Part" }),
    ).toBe("![[Note#Part]]");
  });
});

describe("transclusion/loader", () => {
  const sampleDoc = [
    "---",
    "title: Sample",
    "tags: [design]",
    "---",
    "",
    "# Overview",
    "Top-level intro.",
    "",
    "## Architecture",
    "- **Rust** backend",
    "- [x] Indexed in `VaultDb`",
    "",
    "### Storage Details",
    "Acid redb cache ^storage-block",
    "",
    "## Future Work",
    "Out of scope.",
  ].join("\n");

  it("strips YAML frontmatter and extracts #heading sections or ^blockid lines", () => {
    const full = extractSubpathContent(sampleDoc);
    expect(full).toContain("# Overview");
    expect(full).not.toContain("tags: [design]");

    const arch = extractSubpathContent(sampleDoc, "Architecture");
    expect(arch).toContain("## Architecture");
    expect(arch).toContain("### Storage Details");
    expect(arch).not.toContain("## Future Work");

    const block = extractSubpathContent(sampleDoc, "^storage-block");
    expect(block).toBe("Acid redb cache");
  });

  it("strips strict frontmatter with a BOM, `...` closer, or CRLF endings", () => {
    expect(
      extractSubpathContent(
        "\uFEFF---\ntitle: Sample\ntags: [design]\n...\n# Body\ntext",
      ),
    ).toBe("# Body\ntext");
    expect(
      extractSubpathContent("---\r\ntitle: Sample\r\n---\r\n# Body\ntext"),
    ).toBe("# Body\ntext");
  });

  it("does not strip padded or four-dash fences", () => {
    for (const note of [
      "--- \ntitle: Sample\n---\n# Body",
      " ---\ntitle: Sample\n---\n# Body",
      "----\ntitle: Sample\n---\n# Body",
      "---\ntitle: Sample\n--- \n# Body",
      "---\ntitle: Sample\n----\n# Body",
    ]) {
      expect(extractSubpathContent(note)).toContain("title: Sample");
    }
  });

  it("does not strip a closer on the final line", () => {
    expect(extractSubpathContent("---\ntitle: Sample\n---")).toContain(
      "title: Sample",
    );
  });

  it("waits for the resolver engine before slicing a subpath", async () => {
    const { promise, resolve: finish } = Promise.withResolvers<void>();
    const recognizer = wasmExports
      ? createSubpathRecognizer(wasmExports)
      : null;
    setHostSubpathResolver(recognizer ? recognizer.resolve : null, promise);
    const loading = loadTransclusionContent(
      { notePath: "Sample", subpath: "Architecture" },
      {
        readNote: async () => sampleDoc,
        findLinkTarget: () => ({ path: "Sample.md", type: "note" }),
      },
    );
    let settled = false;
    void loading.then(() => {
      settled = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);

    finish();
    const result = await loading;
    expect(result.status).toBe("ok");
    expect(result.markdown).toContain("## Architecture");
  });

  it("loads note markdown and degrades cleanly to missing status on broken links", async () => {
    const readNote = vi.fn(async (path: string) => {
      if (path === "docs/Sample.md") return sampleDoc;
      throw new Error("ENOENT");
    });

    const ok = await loadTransclusionContent(
      { notePath: "Sample", subpath: "Architecture" },
      {
        readNote,
        findLinkTarget: (name) =>
          name === "Sample"
            ? { path: "docs/Sample.md", type: "note" }
            : undefined,
      },
    );
    expect(ok.status).toBe("ok");
    expect(ok.title).toBe("Sample");
    expect(ok.lines).toEqual([
      "Architecture",
      "• Rust backend",
      "☑ Indexed in VaultDb",
      "Storage Details",
      "Acid redb cache ^storage-block",
    ]);

    const broken = await loadTransclusionContent(
      { notePath: "DoesNotExist.md" },
      { readNote },
    );
    expect(broken.status).toBe("missing");
    expect(broken.reason).toContain("DoesNotExist.md");
  });

  it("resolves a relative transclusion against the note it was written in", async () => {
    const seen: Array<[string, string | undefined]> = [];
    const readNote = vi.fn(async (path: string) => {
      if (path === "drawings/Sub/Sample.md") return sampleDoc;
      throw new Error("ENOENT");
    });
    const result = await loadTransclusionContent(
      { notePath: "./Sample", subpath: "Architecture" },
      {
        sourcePath: "drawings/Sub/Board.excalidraw.md",
        readNote,
        findLinkTarget: (name, sourcePath) => {
          seen.push([name, sourcePath]);
          return name === "./Sample" &&
            sourcePath === "drawings/Sub/Board.excalidraw.md"
            ? { path: "drawings/Sub/Sample.md", type: "note" }
            : undefined;
        },
      },
    );
    expect(seen).toEqual([["./Sample", "drawings/Sub/Board.excalidraw.md"]]);
    expect(result.status).toBe("ok");
    expect(result.notePath).toBe("drawings/Sub/Sample.md");
  });

  it("materializes companion text elements for SVG/PNG export so frames never export as blank boxes", async () => {
    const frameEl = createTransclusionFrameElement({
      id: "frame-arch",
      notePath: "Sample.md",
      subpath: "Architecture",
      x: 100,
      y: 200,
      width: 300,
      height: 200,
    });
    const brokenEl = createTransclusionFrameElement({
      id: "frame-broken",
      notePath: "Ghost.md",
      x: 450,
      y: 200,
      width: 300,
      height: 200,
    });

    const exported = await materializeTransclusionElementsForExport(
      [frameEl, brokenEl],
      {
        readNote: async (path) => {
          if (path === "Sample.md") return sampleDoc;
          throw new Error("missing");
        },
      },
    );

    expect(exported).toHaveLength(4);
    const archText = exported.find(
      (e) => e.id === "frame-arch-transclusion-text",
    );
    expect(archText?.type).toBe("text");
    expect(archText?.text).toContain("Sample #Architecture");
    expect(archText?.text).toContain("• Rust backend");

    const brokenText = exported.find(
      (e) => e.id === "frame-broken-transclusion-text",
    );
    expect(brokenText?.type).toBe("text");
    expect(brokenText?.text).toContain("Note not found: Ghost.md");
  });
});

describe("transclusion/transclusionLayer", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("renders live note markdown, opens the note, and moves frames on camera updates without reloading", async () => {
    const wrapper = document.createElement("div");
    document.body.appendChild(wrapper);
    const onOpenNote = vi.fn();
    const readNote = vi.fn(
      async () => "# Goals\n- Sub-16ms latency\n- Zero slop",
    );
    const layer = mountTransclusionLayer(wrapper, {
      frames: [
        {
          id: "f1",
          notePath: "Design.md",
          subpath: "Goals",
          x: 10,
          y: 20,
          width: 300,
          height: 180,
        },
      ],
      camera: { scrollX: 5, scrollY: 10, zoom: 2 },
      loaderDeps: { readNote },
      onOpenNote,
    });

    const frame = wrapper.querySelector<HTMLElement>(
      "[data-testid='transclusion-frame-f1']",
    );
    expect(frame).not.toBeNull();
    expect(frame!.style.left).toBe("30px");
    expect(frame!.style.top).toBe("60px");
    expect(frame!.style.width).toBe("600px");
    expect(frame!.style.height).toBe("360px");

    await vi.waitFor(() => {
      expect(wrapper.textContent).toContain("• Sub-16ms latency");
    });
    expect(wrapper.textContent).toContain("#Goals");

    const openButton = wrapper.querySelector<HTMLButtonElement>(
      "button[aria-label='Open Design']",
    );
    expect(openButton).not.toBeNull();
    openButton!.click();
    expect(onOpenNote).toHaveBeenCalledWith("Design.md");

    const callsBeforeCamera = readNote.mock.calls.length;
    layer.update({ camera: { scrollX: 0, scrollY: 0, zoom: 1 } });
    expect(frame!.style.left).toBe("10px");
    expect(frame!.style.top).toBe("20px");
    expect(frame!.style.width).toBe("300px");
    expect(frame!.style.height).toBe("180px");
    expect(readNote.mock.calls.length).toBe(callsBeforeCamera);

    layer.update({
      frames: [
        {
          id: "f1",
          notePath: "Design.md",
          subpath: "Goals",
          x: 40,
          y: 50,
          width: 300,
          height: 180,
        },
      ],
    });
    expect(frame!.style.left).toBe("40px");
    expect(frame!.style.top).toBe("50px");
    expect(readNote.mock.calls.length).toBe(callsBeforeCamera);

    layer.destroy();
    expect(
      wrapper.querySelector("[data-testid='transclusion-layer']"),
    ).toBeNull();
  });

  it("renders a clean missing-note card for broken links without crashing", async () => {
    const wrapper = document.createElement("div");
    document.body.appendChild(wrapper);
    const layer = mountTransclusionLayer(wrapper, {
      frames: [
        {
          id: "f-missing",
          notePath: "MissingNote.md",
          subpath: "Section",
          x: 0,
          y: 0,
          width: 280,
          height: 160,
        },
      ],
      loaderDeps: {
        readNote: async () => {
          throw new Error("File not found");
        },
      },
    });

    await vi.waitFor(() => {
      expect(
        wrapper.querySelector("[data-testid='transclusion-missing-card']"),
      ).not.toBeNull();
    });
    expect(wrapper.textContent).toContain("Missing note");
    expect(wrapper.textContent).toContain("MissingNote.md#Section");
    layer.destroy();
  });

  it("passes the drawing source path from a frame through to link resolution", async () => {
    const seen: Array<[string, string | undefined]> = [];
    const wrapper = document.createElement("div");
    document.body.appendChild(wrapper);
    const layer = mountTransclusionLayer(wrapper, {
      frames: [
        {
          id: "f-relative",
          notePath: "./Sample",
          subpath: "Architecture",
          x: 0,
          y: 0,
          width: 300,
          height: 180,
        },
      ],
      loaderDeps: {
        sourcePath: "drawings/Sub/Board.excalidraw.md",
        readNote: async (path) => {
          if (path === "drawings/Sub/Sample.md") {
            return "# Architecture\nTop-level intro.";
          }
          throw new Error("ENOENT");
        },
        findLinkTarget: (name, sourcePath) => {
          seen.push([name, sourcePath]);
          return sourcePath === "drawings/Sub/Board.excalidraw.md"
            ? { path: "drawings/Sub/Sample.md", type: "note" }
            : undefined;
        },
      },
    });

    await vi.waitFor(() => {
      expect(wrapper.textContent).toContain("Architecture");
    });
    expect(seen[0]).toEqual([
      "./Sample",
      "drawings/Sub/Board.excalidraw.md",
    ]);
    layer.destroy();
  });
});
