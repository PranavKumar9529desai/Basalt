import { describe, expect, it } from "vitest";
import {
  CompletionContext,
  type Completion,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  createTagProvider,
  createWikilinkSubpathProvider,
  createWikilinkTargetProvider,
} from "../../src/suggestions/providers";
import {
  suggestionProviders,
  resolveSuggestionResult,
} from "../../src/suggestions/registry";
import type { SuggestionProvider } from "../../src/suggestions/types";
import { canonicalWikilinkTarget } from "../../src/suggestions/link-rows";

function createView(
  doc: string,
  providers: SuggestionProvider[] = [],
  pos = doc.length,
): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: pos },
      extensions: [suggestionProviders(providers)],
    }),
  });
}

function contextAt(view: EditorView, pos = view.state.doc.length) {
  return new CompletionContext(view.state, pos, true);
}

function applyOption(
  option: Completion,
  view: EditorView,
  from: number,
  to: number,
): void {
  if (typeof option.apply !== "function") {
    throw new Error(`expected a function apply, got ${String(option.apply)}`);
  }
  option.apply(view, option, from, to);
}

const headings = ["Heading One", "Intro"];
const blocks = ["abc123", "def456"];

const subpathProvider = createWikilinkSubpathProvider(async () => ({
  headings,
  blocks,
}));

describe("wikilink target provider", () => {
  it("renders the canonical title/folder and match ranges from the suggest row", async () => {
    const provider = createWikilinkTargetProvider(async () => [
      {
        name: "Map.md",
        path: "DSA/Map.md",
        type: "note",
        title: "Map",
        folder: "DSA",
        ambiguous: true,
        indices: [0, 2],
        indicesBasis: "title",
      },
    ]);
    const view = createView("[[ma");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;
    const option = resolved.options[0] as Completion & {
      linkKind?: string;
      linkMatch?: readonly number[];
    };
    expect(option.label).toBe("Map");
    expect(option.detail).toBe("DSA");
    expect(option.linkKind).toBe("note");
    expect(option.linkMatch).toEqual([0, 1, 2, 3]);
    expect(resolved.getMatch?.(option)).toEqual([0, 1, 2, 3]);
    view.destroy();
  });

  it("uses a vault-relative path for ambiguous notes, adds folder slash, keeps asset extension", () => {
    expect(
      canonicalWikilinkTarget({
        name: "Map.md",
        path: "DSA/Map.md",
        title: "Map",
        ambiguous: true,
      }),
    ).toBe("DSA/Map");
    expect(
      canonicalWikilinkTarget({
        name: "docs",
        path: "docs",
        type: "folder",
        title: "docs",
      }),
    ).toBe("docs/");
    expect(
      canonicalWikilinkTarget({
        name: "Projects.base",
        path: "Projects.base",
        type: "asset",
        title: "Projects.base",
      }),
    ).toBe("Projects.base");
    expect(
      canonicalWikilinkTarget({
        name: "Untitled.excalidraw.md",
        path: "Excalidraw/Untitled.excalidraw.md",
        title: "Untitled",
        linkTarget: "Untitled.excalidraw",
      }),
    ).toBe("Untitled.excalidraw");
    expect(
      canonicalWikilinkTarget({
        name: "Untitled.excalidraw.md",
        path: "Excalidraw/Untitled.excalidraw.md",
        title: "Untitled",
        linkTarget: "Excalidraw/Untitled.excalidraw",
        ambiguous: true,
      }),
    ).toBe("Excalidraw/Untitled.excalidraw");
    expect(
      canonicalWikilinkTarget({
        name: "Untitled.excalidraw.md",
        path: "Excalidraw/Untitled.excalidraw.md",
        title: "Untitled.excalidraw",
        ambiguous: true,
      }),
    ).toBe("Excalidraw/Untitled.excalidraw");
    expect(
      canonicalWikilinkTarget({
        name: "readme.markdown",
        path: "notes/readme.markdown",
        title: "readme.markdown",
        ambiguous: true,
      }),
    ).toBe("notes/readme.markdown");
  });

  it("keeps compound suffixes on path-basis labels", async () => {
    const provider = createWikilinkTargetProvider(async () => [
      {
        name: "Untitled.excalidraw.md",
        path: "Excalidraw/Untitled.excalidraw.md",
        type: "note",
        title: "Untitled.excalidraw",
        linkTarget: "Untitled.excalidraw",
        indicesBasis: "path",
      },
    ]);
    const view = createView("[[Excalidraw/Un");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;
    expect(resolved.options[0].label).toBe("Excalidraw/Untitled.excalidraw");
    view.destroy();
  });

  it("keeps compound suffixes in drawing labels and fallback targets", async () => {
    const provider = createWikilinkTargetProvider(async () => [
      {
        name: "Untitled.excalidraw.md",
        path: "Excalidraw/Untitled.excalidraw.md",
        type: "note",
      },
    ]);
    const view = createView("See [[exc");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;
    expect(resolved.options[0].label).toBe("Untitled.excalidraw");
    expect(resolved.options[0].detail).toBe("Excalidraw");
    applyOption(
      resolved.options[0],
      view,
      resolved.from,
      view.state.selection.main.head,
    );
    expect(view.state.doc.toString()).toBe("See [[Untitled.excalidraw]]");
    view.destroy();
  });

  it("offers notes/folders from the fetch callback without touching labels", async () => {
    const provider = createWikilinkTargetProvider(async () => [
      { name: "Note.md", path: "Note.md" },
      { name: "docs", path: "docs", type: "folder" },
      { name: "meeting.md", path: "notes/meeting.md" },
    ]);
    const view = createView("See [[No");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;

    expect(resolved.from).toBe(6);
    expect(resolved.options.map((option) => option.label)).toEqual([
      "Note",
      "docs",
      "meeting",
    ]);
    expect(resolved.options[1].detail).toBeUndefined();
    expect(resolved.options[2].detail).toBe("notes");
    view.destroy();
  });

  it("writes the target and does not duplicate closing brackets", async () => {
    const provider = createWikilinkTargetProvider(async () => [
      { name: "Note.md", path: "Note.md" },
    ]);
    const view = createView("See [[No");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;
    applyOption(
      resolved.options[0],
      view,
      resolved.from,
      view.state.selection.main.head,
    );

    expect(view.state.doc.toString()).toBe("See [[Note]]");
    expect(view.state.selection.main.head).toBe(12);
    view.destroy();
  });

  it("lands after brackets that closeBrackets already inserted", async () => {
    const provider = createWikilinkTargetProvider(async () => [
      { name: "Note.md", path: "Note.md" },
    ]);
    const view = createView("See [[No]]", [], 8);
    const resolved = (await provider.provide(
      contextAt(view, 8),
    )) as CompletionResult;
    applyOption(resolved.options[0], view, resolved.from, 8);

    expect(view.state.doc.toString()).toBe("See [[Note]]");
    expect(view.state.selection.main.head).toBe(12);
    view.destroy();
  });
});

describe("wikilink subpath provider", () => {
  it("offers matching headings and blocks after [[Note#", async () => {
    const view = createView("[[Note#he");
    const resolved = (await subpathProvider.provide(
      contextAt(view),
    )) as CompletionResult;

    expect(resolved.from).toBe(7);
    expect(resolved.options.map((option) => option.label)).toEqual([
      "#Heading One",
    ]);
    expect(resolved.options[0].detail).toBe("Heading");
    view.destroy();
  });

  it("matches block ids with and without the leading caret", async () => {
    const withCaret = createView("[[Note#^ab");
    const withoutCaret = createView("[[Note#ab");

    const caretResult = (await subpathProvider.provide(
      contextAt(withCaret),
    )) as CompletionResult;
    const plainResult = (await subpathProvider.provide(
      contextAt(withoutCaret),
    )) as CompletionResult;

    expect(caretResult.options.map((option) => option.label)).toEqual([
      "#^abc123",
    ]);
    expect(plainResult.options.map((option) => option.label)).toEqual([
      "#^abc123",
    ]);
    withCaret.destroy();
    withoutCaret.destroy();
  });

  it("declines input without a subpath separator", async () => {
    const view = createView("[[No");
    expect(await subpathProvider.provide(contextAt(view))).toBeNull();
    view.destroy();
  });

  it("writes the heading subpath", async () => {
    const view = createView("[[Note#head");
    const resolved = (await subpathProvider.provide(
      contextAt(view),
    )) as CompletionResult;
    applyOption(
      resolved.options[0],
      view,
      resolved.from,
      view.state.selection.main.head,
    );
    expect(view.state.doc.toString()).toBe("[[Note#Heading One]]");
    view.destroy();
  });

  it("writes the block subpath with the caret marker", async () => {
    const view = createView("[[Note#^ab");
    const resolved = (await subpathProvider.provide(
      contextAt(view),
    )) as CompletionResult;
    applyOption(
      resolved.options[0],
      view,
      resolved.from,
      view.state.selection.main.head,
    );
    expect(view.state.doc.toString()).toBe("[[Note#^abc123]]");
    view.destroy();
  });

  it("matches nested heading paths from the canonical scan", async () => {
    const provider = createWikilinkSubpathProvider(async () => ({
      headings: ["Parent", "Child"],
      headingPaths: ["Parent", "Parent#Child"],
      blocks: [],
    }));
    const view = createView("[[Note#Parent#Ch");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;
    expect(resolved.options.map((option) => option.label)).toEqual([
      "#Parent#Child",
    ]);
    applyOption(
      resolved.options[0],
      view,
      resolved.from,
      view.state.selection.main.head,
    );
    expect(view.state.doc.toString()).toBe("[[Note#Parent#Child]]");
    view.destroy();
  });

  it("preserves an existing alias when replacing the subpath", async () => {
    const view = createView("[[Note#he|Shown]]", [], 9);
    const resolved = (await subpathProvider.provide(
      contextAt(view, 9),
    )) as CompletionResult;
    applyOption(resolved.options[0], view, resolved.from, 9);
    expect(view.state.doc.toString()).toBe("[[Note#Heading One|Shown]]");
    expect(view.state.selection.main.head).toBe(26);
    view.destroy();
  });
});

describe("tag provider", () => {
  const provider = createTagProvider(async () => ["task", "project"]);

  it("offers tags after a whitespace-delimited #", async () => {
    const view = createView("x #ta");
    const resolved = (await provider.provide(
      contextAt(view),
    )) as CompletionResult;
    expect(resolved.from).toBe(3);
    expect(resolved.options.map((option) => option.label)).toEqual([
      "task",
      "project",
    ]);
    view.destroy();
  });

  it("declines # attached to a word (URLs)", async () => {
    const view = createView("https://example.com#ta");
    expect(await provider.provide(contextAt(view))).toBeNull();
    view.destroy();
  });

  it("declines line-start heading syntax", async () => {
    const view = createView("# ");
    expect(await provider.provide(contextAt(view))).toBeNull();
    view.destroy();
  });

  it("adds exactly one trailing space and does not create a double space", async () => {
    const bare = createView("x #ta");
    const bareResolved = (await provider.provide(
      contextAt(bare),
    )) as CompletionResult;
    applyOption(
      bareResolved.options[0],
      bare,
      bareResolved.from,
      bare.state.selection.main.head,
    );
    expect(bare.state.doc.toString()).toBe("x #task ");

    const spaced = createView("x #ta ");
    const spacedResolved = (await provider.provide(
      contextAt(spaced, 5),
    )) as CompletionResult;
    applyOption(spacedResolved.options[0], spaced, spacedResolved.from, 5);
    expect(spaced.state.doc.toString()).toBe("x #task ");
    bare.destroy();
    spaced.destroy();
  });
});

describe("built-ins share one override", () => {
  it("resolves all four trigger behaviours through a single registry", async () => {
    const seen: string[] = [];
    const pluginProvider: SuggestionProvider = {
      id: "third-party",
      priority: 25,
      provide: async () => {
        seen.push("third-party");
        return null;
      },
    };
    const links = createWikilinkTargetProvider(async () => [
      { name: "Note.md", path: "Note.md" },
    ]);
    const providers = [
      pluginProvider,
      subpathProvider,
      links,
      createTagProvider(async () => ["task"]),
    ];

    const linkView = createView("[[No", providers);
    const linkResult = (await resolveSuggestionResult(
      contextAt(linkView),
    )) as CompletionResult;
    expect(linkResult.options[0].label).toBe("Note");

    const subpathView = createView("[[Note#", providers);
    const subpathResult = (await resolveSuggestionResult(
      contextAt(subpathView),
    )) as CompletionResult;
    expect(subpathResult.options.map((option) => option.label)).toEqual([
      "#Heading One",
      "#Intro",
      "#^abc123",
      "#^def456",
    ]);

    const tagView = createView("x #", providers);
    const tagResult = (await resolveSuggestionResult(
      contextAt(tagView),
    )) as CompletionResult;
    expect(tagResult.options.map((option) => option.label)).toEqual(["task"]);

    expect(seen).toEqual(["third-party", "third-party"]);
    linkView.destroy();
    subpathView.destroy();
    tagView.destroy();
  });
});
