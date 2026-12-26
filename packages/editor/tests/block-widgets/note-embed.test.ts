/**
 * Note embeds: the `![[…]]` block widget that renders another note's content
 * through the read-only reading surface, slices subpath sections, keeps the raw
 * source above the rendered embed while editing, and falls back to a compact
 * card for cycles, depth limits, missing notes and missing sections.
 */
import { foldedRanges } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BlockHost } from "../../src/block-widgets/contract";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
  invalidateBlockWidgets,
  invalidateBlockWidgetsForPaths,
} from "../../src/block-widgets/registry";
import {
  NOTE_EMBED_THEME,
  noteEmbedBlockSpec,
} from "../../src/block-widgets/note-embed-widget";
import {
  livePreviewPlugin,
  requestPreviewRebuild,
  setPreviewFocus,
} from "../../src/preview/live-preview";import {
  previewBuildModeFacet,
  renderModeReading,
} from "../../src/preview/render-mode";
import { readingExtensions } from "../../src/editor";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { resolveAssetFacet } from "../../src/facets";
import { mediaBlockSpec } from "../../src/block-widgets/media-widget";
import type { SubpathResolver } from "../../src/types";
import {
  createEditorState,
  forceCompleteParse,
  testMarkdownFixture,
} from "../_helpers";

const TARGET_TEXT = [
  "---",
  "title: hidden title",
  "---",
  "# Intro",
  "",
  "Intro body with [[Other]] and #topic.",
  "",
  "## Section",
  "",
  "Section body.",
  "",
  "- [ ] todo item",
  "",
  "# Other heading",
  "",
  "Other body.",
].join("\n");

const SOURCES: Record<string, string> = {
  "Host.md": "# Host\n",
  "Target.md": TARGET_TEXT,
  "Other.md": "# Other\n\nOther body.",
};

function resolveTarget(
  target: string,
  sourcePath?: string,
): { path: string; type: "note"; leafKind: "markdown" } | undefined {
  if (!target) {
    return sourcePath
      ? { path: sourcePath, type: "note", leafKind: "markdown" }
      : undefined;
  }
  const key = target.endsWith(".md") ? target : `${target}.md`;
  return SOURCES[key] !== undefined
    ? { path: key, type: "note", leafKind: "markdown" }
    : undefined;
}

/** Stand-in for the canonical recognizer: the widget renders its result
 *  instead of re-slicing the note itself. */
const sectionResolver: SubpathResolver = (text, subpath) => {
  const from = text.indexOf("## Section");
  const to = text.indexOf("# Other heading");
  if (subpath !== "Section" || from < 0 || to < 0) return null;
  return {
    kind: "heading",
    from,
    to,
    label: "Section",
    dedent: 0,
    marker: null,
    text: text.slice(from, to).trimEnd(),
  };
};

function makeHost(overrides: Partial<BlockHost> = {}): BlockHost {
  return {
    sourcePath: () => "Host.md",
    findLinkTarget: resolveTarget,
    readNoteText: async (path) => SOURCES[path] ?? null,
    resolveSubpath: sectionResolver,
    openLink: vi.fn(),
    openLinkFrom: vi.fn(),
    openLinkToEdit: vi.fn(),
    openTag: vi.fn(),
    openExternalLink: vi.fn(),
    onHoverLink: vi.fn(),
    onHoverLeave: vi.fn(),
    onDismissHover: vi.fn(),
    resolveAsset: () => null,
    getDrawingSvg: async () => null,
    ...overrides,
  };
}

function extensionsFor(host: BlockHost) {
  return [
    livePreviewPlugin,
    blockWidgetSpecsFacet.of(noteEmbedBlockSpec),
    blockHostFacet.of(host),
    NOTE_EMBED_THEME,
    blockWidgetKernel,
  ];
}

function mountEditor(
  doc: string,
  host: BlockHost,
  selection = 0,
): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = createEditorState(doc, {
    selection,
    extensions: extensionsFor(host),
  });
  const view = new EditorView({ state, parent });
  forceCompleteParse(view);
  // jsdom has no OS focus; keep the view's focus state truthful to the
  // explicit test signal so WindowSync does not sync it back to false.
  Object.defineProperty(view, "hasFocus", {
    configurable: true,
    get: () => true,
  });
  view.dispatch({ effects: setPreviewFocus.of(true) });
  return view;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("note embed decoration", () => {
  it("claims a resolved note embed and replaces the whole ![[…]] span", () => {
    const doc = "above\n![[Target]]";
    const from = doc.indexOf("![[");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: extensionsFor(makeHost()),
    });
    expect(report.replaces).toContainEqual(
      expect.objectContaining({ from, to: doc.length, widget: "BlockWidget" }),
    );
  });

  it("claims a plain markdown note even when its filename ends in .excalidraw.md", () => {
    const host = makeHost({
      findLinkTarget: () => ({
        path: "foo.excalidraw.md",
        type: "note",
        leafKind: "markdown",
      }),
      readNoteText: async () => "# Plain prose, not a drawing",
    });
    const doc = "above\n![[foo.excalidraw.md]]";
    const from = doc.indexOf("![[");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: extensionsFor(host),
    });
    expect(report.replaces).toContainEqual(
      expect.objectContaining({
        from,
        to: doc.length,
        widget: "BlockWidget",
      }),
    );
  });

  it("does not claim resolved drawing, kanban, calendar, or pending targets as note prose", () => {
    for (const leafKind of ["drawing", "kanban", "calendar", undefined] as const) {
      const host = makeHost({
        findLinkTarget: () => ({
          path: "Excalidraw/carfleet.md",
          type: "note",
          leafKind,
        }),
        readNoteText: async () => "# Shell",
      });
      const { report } = testMarkdownFixture("above\n![[carfleet]]", {
        selection: 0,
        extensions: extensionsFor(host),
      });
      expect(
        report.replaces.some((entry) => entry.widget === "BlockWidget"),
        `leafKind=${String(leafKind)} must not mount a note embed`,
      ).toBe(false);
    }
  });

  it("keeps raw source and mounts the identical widget below while the caret is inside", () => {
    const doc = "![[Target]]";
    const { report } = testMarkdownFixture(doc, {
      selection: 4,
      extensions: extensionsFor(makeHost()),
    });
    expect(report.replaces.some((entry) => entry.from < entry.to)).toBe(false);
    const points = report.replaces.filter(
      (entry) => entry.from === entry.to && entry.widget === "BlockWidget",
    );
    expect(points).toHaveLength(1);
    expect(points[0].from).toBe(doc.length);
  });

  it("reveals on both inclusive line boundaries when the embed owns its line", () => {
    const doc = "![[Target]]";
    for (const selection of [0, doc.length]) {
      const { report } = testMarkdownFixture(doc, {
        selection,
        extensions: extensionsFor(makeHost()),
      });
      expect(report.replaces.some((entry) => entry.from < entry.to)).toBe(false);
      const points = report.replaces.filter(
        (entry) => entry.from === entry.to && entry.widget === "BlockWidget",
      );
      expect(points).toHaveLength(1);
    }
  });

  it("keeps a mid-paragraph embed rendered when the caret is outside its span", () => {
    const doc = "before ![[Target]] after";
    const start = doc.indexOf("![[");
    const end = doc.indexOf("]]") + 2;
    const { report } = testMarkdownFixture(doc, {
      selection: 1,
      extensions: extensionsFor(makeHost()),
    });
    expect(report.replaces).toContainEqual(
      expect.objectContaining({
        from: start,
        to: end,
        widget: "BlockWidget",
      }),
    );
  });

  it("leaves media embeds to the media widget", () => {
    const host = makeHost({
      resolveAsset: () => "asset:///vault/photo.png",
    });
    const { report } = testMarkdownFixture("![[photo.png]]", {
      selection: 0,
      extensions: [
        resolveAssetFacet.of(host.resolveAsset!),
        ...extensionsFor(host),
        blockWidgetSpecsFacet.of(mediaBlockSpec),
      ],
    });
    // One replace only: media claimed it, so note-embed did not see the node.
    expect(report.replaces).toHaveLength(1);
    expect(report.replaces[0].widget).toBe("BlockWidget");
  });

  it("emits a block-level replace for a mid-paragraph note embed", () => {
    const doc = "before ![[Target]] after";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: extensionsFor(makeHost()),
    });
    const replaced = report.replaces.filter((entry) => entry.from < entry.to);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toMatchObject({
      from: doc.indexOf("!["),
      to: doc.indexOf("]]") + 2,
      widget: "BlockWidget",
      block: true,
    });
  });

  it("keeps the beside-source preview on its own block row mid-paragraph", () => {
    const doc = "before ![[Target]] after";
    const { report } = testMarkdownFixture(doc, {
      selection: doc.indexOf("Target"),
      extensions: extensionsFor(makeHost()),
    });
    // Raw source is revealed (no collapsed replace); the rendered copy is a
    // block point directly below the line.
    expect(report.replaces.some((entry) => entry.from < entry.to)).toBe(false);
    const points = report.replaces.filter(
      (entry) => entry.from === entry.to && entry.widget === "BlockWidget",
    );
    expect(points).toHaveLength(1);
    expect(points[0]).toMatchObject({ from: doc.length, block: true });
  });

  it("keeps surrounding text around a mid-paragraph note embed", async () => {
    const doc = "before ![[Target]] after";
    const view = mountEditor(doc, makeHost());
    await tick();
    expect(view.dom.querySelector(".cm-note-embed")).not.toBeNull();
    expect(view.dom.textContent).toContain("before");
    expect(view.dom.textContent).toContain("after");
    expect(view.state.doc.toString()).toBe(doc);
    view.destroy();
  });

  it("keeps table cells on the existing inline path", () => {
    const doc = "| a |\n| --- |\n| ![[Target]] |";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [
        ...extensionsFor(makeHost()),
        blockWidgetSpecsFacet.of(tableBlockSpec),
      ],
    });
    // The table widget claims the whole table before its children are walked.
    expect(report.replaces).toHaveLength(1);
    expect(report.replaces[0].from).toBe(0);
    expect(report.replaces[0].to).toBe(doc.length);
  });
});

describe("note embed rendering", () => {
  it("renders a whole-note embed with a basename title row and no frontmatter", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    expect(
      view.dom.querySelector(".cm-note-embed-title-label")?.textContent,
    ).toBe("Target");
    const body = view.dom.querySelector(".cm-note-embed-body");
    expect(body).not.toBeNull();
    expect(body?.textContent).toContain("Intro body");
    expect(body?.textContent).not.toContain("hidden title");
    expect(view.dom.querySelector(".cm-note-embed-loading")).toBeNull();
    view.destroy();
  });

  it("resolves media inside an embed against the embedded note", async () => {
    const resolveAsset = vi.fn((target: string, _source?: string) =>
      target === "photo.png" ? "asset:///photo.png" : null,
    );
    const host = makeHost({
      resolveAsset,
      findLinkTarget: (target, sourcePath) =>
        target === "Media"
          ? { path: "Media.md", type: "note", leafKind: "markdown" }
          : resolveTarget(target, sourcePath),
      readNoteText: async (path) =>
        path === "Media.md" ? "![[photo.png]]" : (SOURCES[path] ?? null),
    });
    const view = mountEditor("![[Media]]", host);
    await tick();
    expect(resolveAsset).toHaveBeenCalledWith("photo.png", "Media.md");
    view.destroy();
  });

  it("renders only the resolved section and no title bar for a section embed", async () => {
    const view = mountEditor("![[Target#Section]]", makeHost());
    await tick();
    expect(view.dom.querySelector(".cm-note-embed-title")).toBeNull();
    const body = view.dom.querySelector(".cm-note-embed-body");
    expect(body?.textContent).toContain("Section body");
    expect(body?.textContent).not.toContain("Intro body");
    view.destroy();
  });

  it("mounts the beside-source copy with the same chrome as the collapsed one", async () => {
    const view = mountEditor("![[Target]]", makeHost(), 4);
    await tick();
    const beside = view.dom.querySelector(
      ".cm-note-embed[data-beside-source='true']",
    );
    expect(beside).not.toBeNull();
    expect(
      beside?.querySelector(".cm-note-embed-title-label")?.textContent,
    ).toBe("Target");
    expect(beside?.querySelector(".cm-note-embed-open")).not.toBeNull();
    // Raw source line is still the editable document text above it.
    expect(view.state.doc.toString()).toBe("![[Target]]");
    view.destroy();
  });

  it("renders nested embeds inside the nested surface", async () => {
    const texts: Record<string, string> = {
      ...SOURCES,
      "Target.md": `${TARGET_TEXT}\n\n![[Other]]`,
    };
    const host = makeHost({
      findLinkTarget: (target, sourcePath) => {
        if (!target) {
          return sourcePath
            ? { path: sourcePath, type: "note", leafKind: "markdown" }
            : undefined;
        }
        const key = target.endsWith(".md") ? target : `${target}.md`;
        return texts[key] !== undefined
          ? { path: key, type: "note", leafKind: "markdown" }
          : undefined;
      },
      readNoteText: async (path) => texts[path] ?? null,
    });
    const view = mountEditor("![[Target]]", host);
    await vi.waitFor(() => {
      expect(
        view.dom.querySelectorAll(".cm-note-embed").length,
      ).toBeGreaterThan(1);
    });
    view.destroy();
  });

  it("delegates block and footnote subpaths to the canonical resolver", async () => {
    const resolve = vi.fn<SubpathResolver>((_text, subpath) => {
      if (subpath === "^block") {
        return {
          kind: "block",
          from: 0,
          to: 3,
          label: "block",
          dedent: 2,
          marker: [1, 2],
          text: "block body",
        };
      }
      if (subpath === "[^note]") {
        return {
          kind: "footnote",
          from: 0,
          to: 3,
          label: "note",
          dedent: 0,
          marker: null,
          text: "footnote body",
        };
      }
      return null;
    });
    const view = mountEditor(
      "![[Target#^block]]\n\n![[Target#[^note] ]]",
      makeHost({ resolveSubpath: resolve }),
    );
    await tick();
    expect(resolve).toHaveBeenCalledWith(TARGET_TEXT, "^block");
    expect(resolve).toHaveBeenCalledWith(TARGET_TEXT, "[^note]");
    expect(view.dom.textContent).toContain("block body");
    expect(view.dom.textContent).toContain("footnote body");
    view.destroy();
  });

  it("renders through the same widget in a reading-mode surface", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const host = makeHost();
    const view = new EditorView({
      state: EditorState.create({
        doc: "![[Target]]",
        extensions: [
          // The reading surface forwards the same note-embed capabilities the
          // editor's live surface injects.
          ...readingExtensions({
            findLinkTarget: host.findLinkTarget,
            readNoteText: host.readNoteText,
            resolveSubpath: host.resolveSubpath,
            openLinkToEdit: host.openLinkToEdit,
            onOpenTag: host.openTag,
            openExternalLink: host.openExternalLink,
            onHoverLink: host.onHoverLink,
            onHoverLeave: host.onHoverLeave,
            onDismissHover: host.onDismissHover,
          }),
          renderModeReading,
        ],
      }),
      parent,
    });
    await tick();
    expect(view.dom.querySelector(".cm-note-embed")).not.toBeNull();
    expect(
      view.dom.querySelector(".cm-note-embed-title-label")?.textContent,
    ).toBe("Target");
    view.destroy();
  });

  it("opens an edit session and selects the raw embed span on click", async () => {
    const doc = "above\n![[Target]]";
    const embed = "![[Target]]";
    const view = mountEditor(doc, makeHost(), 0);
    await tick();
    const line = view.dom.querySelector(".cm-note-embed-body .cm-line");
    line?.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
    );
    await tick();
    const selection = view.state.selection.main;
    expect(selection.from).toBe(doc.indexOf("![["));
    expect(selection.to).toBe(doc.length);
    expect(selection.head).toBe(selection.from);
    expect(selection.anchor).toBe(selection.to);
    expect(view.dom.querySelector(".cm-widget-selected")).toBeNull();
    expect(view.dom.textContent).toContain(embed);
    const beside = view.dom.querySelector(
      ".cm-note-embed[data-beside-source='true']",
    );
    expect(beside).not.toBeNull();
    expect(beside?.querySelector(".cm-note-embed-body")).not.toBeNull();
    view.destroy();
  });

  it("marks beside-source preview frames as non-selectable mirrors", async () => {
    const view = mountEditor("![[Target]]", makeHost(), 4);
    await tick();
    const beside = view.dom.querySelector(
      ".cm-note-embed[data-beside-source='true']",
    );
    expect(beside).not.toBeNull();
    const frame = beside?.closest<HTMLElement>(".cm-block-frame");
    expect(frame?.dataset.widgetPlacement).toBe("preview");
    expect(frame?.dataset.widgetFrom).toBeUndefined();
    expect(frame?.dataset.widgetTo).toBeUndefined();
    view.destroy();
  });

  it("maps a click on the beside-source copy to the raw source selection", async () => {
    const doc = "![[Target]]";
    const view = mountEditor(doc, makeHost(), 4);
    await tick();
    const beside = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed[data-beside-source='true']",
    );
    expect(beside).not.toBeNull();
    // The frame (not the nested content) owns the preview-click mapping.
    beside!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
    );
    const selection = view.state.selection.main;
    expect(selection.from).toBe(0);
    expect(selection.to).toBe(doc.length);
    view.destroy();
  });

  it("rebinds the open action when the revealed embed is repointed", async () => {
    const host = makeHost();
    const view = mountEditor("![[Target]]", host, 4);
    await tick();
    const next = "![[Other]]";
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: next },
      selection: { anchor: 4 },
    });
    await vi.waitFor(() => {
      expect(
        view.dom.querySelector(
          ".cm-note-embed[data-beside-source='true'] .cm-note-embed-open",
        ),
      ).not.toBeNull();
    });
    view.dom
      .querySelector<HTMLElement>(
        ".cm-note-embed[data-beside-source='true'] .cm-note-embed-open",
      )
      ?.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
        }),
      );
    expect(host.openLinkToEdit).toHaveBeenCalledWith("Other.md", {
      mode: "current",
    });
    view.destroy();
  });

  it("removes the whole-note title row when the embed gains a subpath", async () => {
    const view = mountEditor("![[Target]]", makeHost(), 4);
    await tick();
    expect(
      view.dom.querySelector(
        ".cm-note-embed[data-beside-source='true'] .cm-note-embed-title",
      ),
    ).not.toBeNull();
    view.dispatch({
      changes: {
        from: 0,
        to: view.state.doc.length,
        insert: "![[Target#Section]]",
      },
      selection: { anchor: 4 },
    });
    await vi.waitFor(() => {
      expect(view.dom.querySelector(".cm-note-embed-title")).toBeNull();
    });
    view.destroy();
  });

  it("opens the source note at the subpath in edit mode with modifier leaf modes", async () => {
    const host = makeHost();
    const view = mountEditor("![[Target#Section]]", host);
    await tick();
    const open = view.dom.querySelector<HTMLElement>(".cm-note-embed-open");
    open?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
        ctrlKey: true,
      }),
    );
    expect(host.openLinkToEdit).toHaveBeenCalledWith("Target.md", {
      mode: "tab",
      subpath: "Section",
    });
    view.destroy();
  });
});

describe("note embed fallbacks", () => {
  it("stops a self embed with a cycle card", async () => {
    const view = mountEditor(
      "![[Target]]",
      makeHost({ sourcePath: () => "Target.md" }),
    );
    await tick();
    const card = view.dom.querySelector(".cm-note-embed-fallback");
    expect(card?.getAttribute("data-note-embed-fallback")).toBe("cycle");
    expect(view.dom.querySelector(".cm-note-embed-body")).toBeNull();
    view.destroy();
  });

  it("stops an ancestor cycle", async () => {
    const view = mountEditor(
      "![[Target]]",
      makeHost({
        noteEmbedContext: { ancestors: ["Host.md", "Target.md"], depth: 1 },
      }),
    );
    await tick();
    expect(
      view.dom
        .querySelector(".cm-note-embed-fallback")
        ?.getAttribute("data-note-embed-fallback"),
    ).toBe("cycle");
    view.destroy();
  });

  it("stops at the depth cap", async () => {
    const view = mountEditor(
      "![[Target]]",
      makeHost({ noteEmbedContext: { ancestors: ["A.md"], depth: 3 } }),
    );
    await tick();
    expect(
      view.dom
        .querySelector(".cm-note-embed-fallback")
        ?.getAttribute("data-note-embed-fallback"),
    ).toBe("depth");
    view.destroy();
  });

  it("renders an unresolved note as a recoverable card that opens/creates on click", async () => {
    const host = makeHost();
    const view = mountEditor("![[Missing]]", host);
    await tick();
    const card =
      view.dom.querySelector<HTMLElement>(".cm-note-embed-fallback");
    expect(card?.getAttribute("data-note-embed-fallback")).toBe("unresolved");
    card?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(host.openLink).toHaveBeenCalledWith("Missing", {
      mode: "current",
      subpath: undefined,
    });
    view.destroy();
  });

  it("renders a missing note when the read fails", async () => {
    const view = mountEditor(
      "![[Target]]",
      makeHost({ readNoteText: async () => null }),
    );
    await tick();
    expect(
      view.dom
        .querySelector(".cm-note-embed-fallback")
        ?.getAttribute("data-note-embed-fallback"),
    ).toBe("missing");
    view.destroy();
  });

  it("renders a missing-section card when the resolver selects nothing", async () => {
    const view = mountEditor(
      "![[Target#Nope]]",
      makeHost(),
    );
    await tick();
    expect(
      view.dom
        .querySelector(".cm-note-embed-fallback")
        ?.getAttribute("data-note-embed-fallback"),
    ).toBe("missing-section");
    view.destroy();
  });
});

describe("note embed interactions", () => {
  it("keeps links interactive with the embedded note as source", async () => {
    const host = makeHost();
    const view = mountEditor("![[Target]]", host);
    await tick();
    const link = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-live-wikilink",
    );
    expect(link).not.toBeNull();
    // jsdom has no layout; the click handler's coordinate path is exercised in
    // the real app, its text fallback here.
    const posSpy = vi
      .spyOn(EditorView.prototype, "posAtCoords")
      .mockReturnValue(null);
    link?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(host.openLinkFrom).toHaveBeenCalledWith(
      "Other.md",
      "Target.md",
      { mode: "current" },
    );
    posSpy.mockRestore();
    view.destroy();
  });

  it("keeps tags interactive", async () => {
    const host = makeHost();
    const view = mountEditor("![[Target]]", host);
    await tick();
    const tag = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-live-tag",
    );
    tag?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(host.openTag).toHaveBeenCalledWith("topic");
    view.destroy();
  });

  it("renders task checkboxes inert", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    const checkbox = view.dom.querySelector<HTMLInputElement>(
      ".cm-note-embed-body .cm-task-checkbox-input",
    );
    expect(checkbox).not.toBeNull();
    checkbox!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(checkbox!.checked).toBe(false);
    view.destroy();
  });

  it("gives links inside the embed normal hover previews, and none to the wrapper", async () => {
    const host = makeHost();
    const view = mountEditor("![[Target]]", host);
    await tick();
    vi.useFakeTimers();
    const link = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-live-wikilink",
    );
    link?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(400);
    expect(host.onHoverLink).toHaveBeenCalledWith(
      expect.objectContaining({ target: "Other.md" }),
    );
    const wrapper = view.dom.querySelector(".cm-note-embed");
    expect(wrapper?.classList.contains("cm-live-wikilink")).toBe(false);
    wrapper?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    vi.advanceTimersByTime(400);
    expect(host.onHoverLink).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
    view.destroy();
  });

  it("forwards tag, external-link and hover callbacks in reading mode", async () => {
    const host = makeHost({
      readNoteText: async () =>
        '# Intro\n\n<div><a href="https://example.com">site</a></div>\n\n[[Other]] #topic',
    });
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "![[Target]]",
        extensions: [
          ...readingExtensions({
            findLinkTarget: host.findLinkTarget,
            readNoteText: host.readNoteText,
            resolveSubpath: host.resolveSubpath,
            onOpenTag: host.openTag,
            openExternalLink: host.openExternalLink,
            onHoverLink: host.onHoverLink,
            onHoverLeave: host.onHoverLeave,
            onDismissHover: host.onDismissHover,
          }),
          renderModeReading,
        ],
      }),
      parent,
    });
    await tick();

    const tag = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-live-tag",
    );
    tag?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(host.openTag).toHaveBeenCalledWith("topic");

    const external = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body a[href='https://example.com']",
    );
    expect(view.dom.querySelector(".cm-note-embed-body .cm-live-html-block"))
      .not.toBeNull();
    expect(external).not.toBeNull();
    external?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(host.openExternalLink).toHaveBeenCalledWith("https://example.com");

    const link = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-live-wikilink",
    );
    link?.dispatchEvent(
      new MouseEvent("mouseover", { bubbles: true, ctrlKey: true }),
    );
    expect(host.onHoverLink).toHaveBeenCalledWith(
      expect.objectContaining({ target: "Other.md" }),
    );
    link?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    expect(host.onHoverLeave).toHaveBeenCalledWith(link);
    view.destroy();
  });
});

describe("note embed whole-embed fold", () => {
  function embedRoot(view: EditorView): HTMLElement {
    const root = view.dom.querySelector<HTMLElement>(".cm-note-embed");
    expect(root).not.toBeNull();
    return root!;
  }

  function foldControl(root: HTMLElement): HTMLButtonElement {
    const button = root.querySelector<HTMLButtonElement>(
      ".cm-note-embed-fold",
    );
    expect(button).not.toBeNull();
    return button!;
  }

  it("renders a keyboard-focusable leading control, expanded by default", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    const root = embedRoot(view);
    const fold = foldControl(root);
    expect(fold.tagName).toBe("BUTTON");
    expect(fold.tabIndex).toBe(0);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(fold.getAttribute("aria-label")).toBe("Collapse embed");
    expect(fold.getAttribute("aria-controls")).toBe(
      root.querySelector(".cm-note-embed-body")?.id,
    );
    expect(root.classList.contains("is-collapsed")).toBe(false);
    view.destroy();
  });

  it("collapses to a one-line label card without touching note bytes", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    foldControl(embedRoot(view)).click();
    await tick();
    const root = embedRoot(view);
    expect(root.classList.contains("is-collapsed")).toBe(true);
    const fold = foldControl(root);
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(fold.getAttribute("aria-label")).toBe("Expand embed");
    expect(
      root.querySelector(".cm-note-embed-compact-label")?.textContent,
    ).toBe("Target");
    // The one-line card keeps the open action and the body stays mounted;
    // the collapsed class is what hides it.
    expect(root.querySelector(".cm-note-embed-open")).not.toBeNull();
    expect(root.querySelector(".cm-note-embed-body")).not.toBeNull();
    expect(view.state.doc.toString()).toBe("![[Target]]");
    view.destroy();
  });

  it("labels a collapsed section embed with its subpath", async () => {
    const view = mountEditor("![[Target#Section]]", makeHost());
    await tick();
    foldControl(embedRoot(view)).click();
    await tick();
    expect(
      embedRoot(view).querySelector(".cm-note-embed-compact-label")
        ?.textContent,
    ).toBe("Target#Section");
    view.destroy();
  });

  it("maps the fold through edits above the embed", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    foldControl(embedRoot(view)).click();
    await tick();
    view.dispatch({ changes: { from: 0, insert: "line above\n" } });
    await tick();
    const root = embedRoot(view);
    expect(root.classList.contains("is-collapsed")).toBe(true);
    expect(foldControl(root).getAttribute("aria-expanded")).toBe("false");
    view.destroy();
  });

  it("shares one fold choice with the beside-source copy", async () => {
    const doc = "above\n![[Target]]";
    const embedAt = doc.indexOf("![[");
    const view = mountEditor(doc, makeHost(), 0);
    await tick();
    foldControl(embedRoot(view)).click();
    await tick();

    view.focus();
    view.dispatch({ selection: { anchor: embedAt + 4 } });
    await tick();
    const beside = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed[data-beside-source='true']",
    );
    expect(beside).not.toBeNull();
    expect(beside!.classList.contains("is-collapsed")).toBe(true);

    // Expanding from the beside-source copy is the same session entry.
    foldControl(beside!).click();
    await tick();
    expect(beside!.classList.contains("is-collapsed")).toBe(false);

    view.dispatch({ selection: { anchor: 0 } });
    await tick();
    const atRest = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed:not([data-beside-source])",
    );
    expect(atRest).not.toBeNull();
    expect(atRest!.classList.contains("is-collapsed")).toBe(false);

    // Collapsing from the beside-source copy also reaches the at-rest copy.
    view.dispatch({ selection: { anchor: embedAt + 4 } });
    await tick();
    const besideAgain = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed[data-beside-source='true']",
    );
    foldControl(besideAgain!).click();
    await tick();
    view.dispatch({ selection: { anchor: 0 } });
    await tick();
    expect(
      view.dom
        .querySelector<HTMLElement>(
          ".cm-note-embed:not([data-beside-source])",
        )!
        .classList.contains("is-collapsed"),
    ).toBe(true);
    view.destroy();
  });

  it("does not persist the fold into a reopened editor", async () => {
    const first = mountEditor("![[Target]]", makeHost());
    await tick();
    foldControl(embedRoot(first)).click();
    await tick();
    expect(embedRoot(first).classList.contains("is-collapsed")).toBe(true);
    first.destroy();

    const second = mountEditor("![[Target]]", makeHost());
    await tick();
    expect(embedRoot(second).classList.contains("is-collapsed")).toBe(false);
    second.destroy();
  });

  it("offers no fold on an unresolved fallback card", async () => {
    const view = mountEditor("![[Missing]]", makeHost());
    await tick();
    expect(view.dom.querySelector(".cm-note-embed-fallback")).not.toBeNull();
    expect(view.dom.querySelector(".cm-note-embed-fold")).toBeNull();
    view.destroy();
  });
});

describe("note embed inner folds", () => {
  it("folds a heading inside the embed without touching the host fold state", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    const indicator = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-fold-indicator",
    );
    expect(indicator).not.toBeNull();
    indicator!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    expect(
      view.dom.querySelector(
        ".cm-note-embed-body .cm-fold-indicator.is-collapsed",
      ),
    ).not.toBeNull();
    // The nested surface owns the fold; the host note keeps its own state.
    expect(foldedRanges(view.state).size).toBe(0);
    view.destroy();
  });

  it("renders a heading section with its raw HTML table expanded on mount", async () => {
    const text =
      "### Heading\n\n<table><tbody><tr><td>cell value</td></tr></tbody></table>";
    const view = mountEditor(
      "![[Target]]",
      makeHost({ readNoteText: async () => text }),
    );
    await tick();
    const body = view.dom.querySelector(".cm-note-embed-body");
    const table = body?.querySelector("table");
    expect(table).not.toBeNull();
    expect(table?.textContent).toContain("cell value");
    // The heading starts expanded; nothing hides the table behind a fold.
    expect(body?.querySelector(".cm-fold-indicator.is-collapsed")).toBeNull();
    expect(body?.querySelector(".cm-foldPlaceholder")).toBeNull();
    view.destroy();
  });

  it("toggles a nested fold from its chevron without revealing the source", async () => {
    const view = mountEditor("above\n![[Target]]", makeHost(), 0);
    await tick();
    // jsdom has no layout: CM's own mousedown path would scan coordinates.
    const posSpy = vi
      .spyOn(EditorView.prototype, "posAtCoords")
      .mockReturnValue(null);
    const indicator = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-fold-indicator",
    );
    expect(indicator).not.toBeNull();
    indicator!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
    );
    indicator!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    await tick();
    expect(
      view.dom.querySelector(
        ".cm-note-embed-body .cm-fold-indicator.is-collapsed",
      ),
    ).not.toBeNull();
    // The chevron gesture did not run the body reveal.
    expect(
      view.dom.querySelector(".cm-note-embed[data-beside-source='true']"),
    ).toBeNull();
    expect(view.state.selection.main.empty).toBe(true);
    expect(view.dom.querySelector(".cm-widget-selected")).toBeNull();

    // Clicking the folded placeholder unfolds the same section.
    const placeholder = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-foldPlaceholder",
    );
    expect(placeholder).not.toBeNull();
    placeholder!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }),
    );
    placeholder!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }),
    );
    await tick();
    expect(
      view.dom.querySelector(".cm-note-embed-body .cm-foldPlaceholder"),
    ).toBeNull();
    expect(
      view.dom.querySelector(
        ".cm-note-embed-body .cm-fold-indicator.is-collapsed",
      ),
    ).toBeNull();
    posSpy.mockRestore();
    view.destroy();
  });

  it("honours an authored callout fold marker inside the embed", async () => {
    // A leading paragraph keeps the callout header off the nested surface's
    // caret line, which normally stays raw (the selection starts at 0).
    const text = "intro\n\n> [!note]- Folded note\n> body text";
    const view = mountEditor(
      "![[Target]]",
      makeHost({
        findLinkTarget: () => ({
          path: "Target.md",
          type: "note",
          leafKind: "markdown",
        }),
        readNoteText: async () => text,
      }),
    );
    await tick();
    const fold = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-callout-fold",
    );
    expect(fold).not.toBeNull();
    expect(fold!.getAttribute("aria-expanded")).toBe("false");
    expect(
      view.dom.querySelector(".cm-note-embed-body .cm-callout-folded"),
    ).not.toBeNull();

    fold!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    expect(
      view.dom.querySelector(".cm-note-embed-body .cm-callout-folded"),
    ).toBeNull();
    view.destroy();
  });
});

describe("note embed accessibility", () => {
  it("labels the embedded content group", async () => {
    const view = mountEditor("![[Target#Section]]", makeHost());
    await tick();
    const root = view.dom.querySelector(".cm-note-embed");
    expect(root?.getAttribute("role")).toBe("group");
    expect(root?.getAttribute("aria-label")).toBe("Target#Section embed");
    view.destroy();
  });

  it("exposes embedded prose as a document, not a nested textbox", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    expect(
      view.dom
        .querySelector(".cm-note-embed-body .cm-content")
        ?.getAttribute("role"),
    ).toBe("document");
    view.destroy();
  });

  it("marks task checkboxes inert and out of the tab order", async () => {
    const view = mountEditor("![[Target]]", makeHost());
    await tick();
    const checkbox = view.dom.querySelector<HTMLInputElement>(
      ".cm-note-embed-body .cm-task-checkbox-input",
    );
    expect(checkbox).not.toBeNull();
    expect(checkbox!.disabled).toBe(true);
    expect(checkbox!.getAttribute("aria-disabled")).toBe("true");
    expect(checkbox!.tabIndex).toBe(-1);
    checkbox!.click();
    expect(view.state.doc.toString()).toBe("![[Target]]");
    view.destroy();
  });
});

describe("note embed reading/export parity", () => {
  it("mounts the same widget and fold chrome in document build mode", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      state: EditorState.create({
        doc: "![[Target]]",
        extensions: [
          ...readingExtensions({}),
          blockHostFacet.of(makeHost()),
          renderModeReading,
          previewBuildModeFacet.of("document"),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ],
      }),
      parent,
    });
    await tick();
    const root = view.dom.querySelector<HTMLElement>(".cm-note-embed");
    expect(root).not.toBeNull();
    expect(
      root!.querySelector(".cm-note-embed-title-label")?.textContent,
    ).toBe("Target");
    expect(root!.querySelector(".cm-note-embed-fold")).not.toBeNull();
    expect(root!.querySelector(".cm-note-embed-body")).not.toBeNull();
    view.destroy();
  });

  it("marks embeds loading, ready and fallback for export readiness", async () => {
    const loading = mountEditor("![[Target]]", makeHost());
    expect(
      loading.dom.querySelector<HTMLElement>(".cm-note-embed")?.dataset
        .noteEmbedState,
    ).toBe("loading");
    await tick();
    expect(
      loading.dom.querySelector<HTMLElement>(".cm-note-embed")?.dataset
        .noteEmbedState,
    ).toBe("ready");
    loading.destroy();

    const fallback = mountEditor("![[Missing]]", makeHost());
    await tick();
    expect(
      fallback.dom.querySelector<HTMLElement>(".cm-note-embed")?.dataset
        .noteEmbedState,
    ).toBe("fallback");
    fallback.destroy();
  });
});
describe("note embed freshness and viewport lifecycle", () => {
  it("patches embedded content in place when the target buffer changes", async () => {
    let targetText = TARGET_TEXT;
    const view = mountEditor(
      "![[Target#Section]]",
      makeHost({ readNoteText: async () => targetText }),
    );
    await tick();
    const before = view.dom.querySelector(
      ".cm-note-embed-body .cm-content",
    );
    expect(before?.textContent).toContain("Section body.");

    targetText = TARGET_TEXT.replace("Section body.", "Section body edited.");
    invalidateBlockWidgets(view);
    await vi.waitFor(() => {
      expect(
        view.dom.querySelector(".cm-note-embed-body .cm-content")?.textContent,
      ).toContain("Section body edited.");
    });

    // The same nested editor DOM: content was patched, not remounted.
    expect(view.dom.querySelector(".cm-note-embed-body .cm-content")).toBe(
      before,
    );
    // A pull-on-read refresh does not flash the loading card over content.
    expect(view.dom.querySelector(".cm-note-embed-loading")).toBeNull();
    view.destroy();
  });

  it("refreshes only the embed displaying a changed path", async () => {
    const reads = new Map<string, number>();
    const view = mountEditor(
      "![[Target]]\n\n![[Other]]",
      makeHost({
        readNoteText: async (path) => {
          reads.set(path, (reads.get(path) ?? 0) + 1);
          return SOURCES[path] ?? null;
        },
      }),
    );
    await vi.waitFor(() => {
      expect(
        view.dom.querySelectorAll(".cm-note-embed-body").length,
      ).toBe(2);
    });
    const targetReads = reads.get("Target.md") ?? 0;
    const otherReads = reads.get("Other.md") ?? 0;

    invalidateBlockWidgetsForPaths(view, ["Target.md"]);
    await vi.waitFor(() => {
      expect(reads.get("Target.md")).toBe(targetReads + 1);
    });
    // The unrelated embed was not asked to reload: no IPC/query storm.
    expect(reads.get("Other.md")).toBe(otherReads);
    view.destroy();
  });

  it("keeps inner fold state and scroll across a live content update", async () => {
    let targetText = TARGET_TEXT;
    const view = mountEditor(
      "![[Target]]",
      makeHost({ readNoteText: async () => targetText }),
    );
    await tick();
    const indicator = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-fold-indicator",
    );
    indicator!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await tick();
    expect(
      view.dom.querySelector(
        ".cm-note-embed-body .cm-fold-indicator.is-collapsed",
      ),
    ).not.toBeNull();
    const scroller = view.dom.querySelector<HTMLElement>(
      ".cm-note-embed-body .cm-scroller",
    )!;
    scroller.scrollTop = 42;

    targetText = `${TARGET_TEXT}\n\nAppended paragraph.`;
    invalidateBlockWidgets(view);
    await vi.waitFor(() => {
      expect(view.dom.textContent).toContain("Appended paragraph.");
    });

    expect(scroller.scrollTop).toBe(42);
    expect(
      view.dom.querySelector(
        ".cm-note-embed-body .cm-fold-indicator.is-collapsed",
      ),
    ).not.toBeNull();
    view.destroy();
  });

  it("re-resolves the target after a rename and falls back after a delete", async () => {
    const texts: Record<string, string> = {
      "Target.md": "# Target\n\nOriginal body.",
      "Renamed.md": "# Renamed\n\nRenamed body.",
    };
    let resolved: string | undefined = "Target.md";
    const host = makeHost({
      findLinkTarget: () =>
        resolved
          ? { path: resolved, type: "note", leafKind: "markdown" as const }
          : undefined,
      readNoteText: async (path) => texts[path] ?? null,
    });
    const view = mountEditor("above\n![[Target]]", host);
    await tick();
    expect(
      view.dom.querySelector(".cm-note-embed-title-label")?.textContent,
    ).toBe("Target");
    expect(view.dom.textContent).toContain("Original body.");

    resolved = "Renamed.md";
    requestPreviewRebuild(view);
    await tick();
    expect(
      view.dom.querySelector(".cm-note-embed-title-label")?.textContent,
    ).toBe("Renamed");
    expect(view.dom.textContent).toContain("Renamed body.");
    expect(view.dom.textContent).not.toContain("Original body.");

    resolved = undefined;
    requestPreviewRebuild(view);
    await tick();
    expect(
      view.dom
        .querySelector(".cm-note-embed-fallback")
        ?.getAttribute("data-note-embed-fallback"),
    ).toBe("unresolved");
    expect(view.dom.querySelector(".cm-note-embed-body")).toBeNull();
    view.destroy();
  });

  it("mounts the nested editor only while the embed is in the viewport", async () => {
    class TestIntersectionObserver {
      static instances: TestIntersectionObserver[] = [];
      readonly targets = new Set<Element>();
      disconnected = false;
      constructor(
        private readonly callback: IntersectionObserverCallback,
      ) {
        TestIntersectionObserver.instances.push(this);
      }
      observe(target: Element): void {
        this.targets.add(target);
      }
      unobserve(target: Element): void {
        this.targets.delete(target);
      }
      disconnect(): void {
        this.disconnected = true;
        this.targets.clear();
      }
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
      notify(isIntersecting: boolean): void {
        this.callback(
          [...this.targets].map(
            (target) =>
              ({ target, isIntersecting }) as IntersectionObserverEntry,
          ),
          this as unknown as IntersectionObserver,
        );
      }
    }
    vi.stubGlobal("IntersectionObserver", TestIntersectionObserver);
    try {
      const view = mountEditor("![[Target#Section]]", makeHost());
      await tick();
      const root = view.dom.querySelector<HTMLElement>(".cm-note-embed")!;
      const observer = TestIntersectionObserver.instances.at(-1)!;
      expect(observer.targets.has(root)).toBe(true);
      expect(root.dataset.noteEmbedViewport).toBe("deferred");
      // Nothing nested is mounted before the first intersection; the frame
      // keeps the estimated height.
      expect(root.querySelector(".cm-note-embed-body")).toBeNull();
      const placeholder = root.querySelector<HTMLElement>(
        ".cm-note-embed-placeholder",
      );
      expect(placeholder).not.toBeNull();
      expect(placeholder!.style.height).toBe("140px");

      observer.notify(true);
      await tick();
      expect(root.querySelector(".cm-note-embed-body")).not.toBeNull();
      expect(root.querySelector(".cm-note-embed-placeholder")).toBeNull();
      expect(root.dataset.noteEmbedViewport).toBe("visible");

      observer.notify(false);
      await tick();
      expect(root.querySelector(".cm-note-embed-body")).toBeNull();
      expect(root.querySelector(".cm-note-embed-placeholder")).not.toBeNull();
      expect(root.dataset.noteEmbedViewport).toBe("deferred");

      view.destroy();
      expect(observer.disconnected).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
