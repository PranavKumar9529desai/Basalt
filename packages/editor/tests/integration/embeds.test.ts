/**
 * Embed rendering in live-preview's single walk.
 *
 * Resolved media is claimed by the `media` block-widget spec: replaced at rest,
 * and shown beside its raw source while the caret is inside the embed (the
 * kernel's `previewWhileEditing`). Unresolved targets keep the chip fallback.
 * Reading mode renders media without emitting a chip.
 */
import { describe, expect, it } from "vitest";
import type { EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  SearchQuery,
  openSearchPanel,
  search,
  setSearchQuery,
} from "@codemirror/search";
import { resolveAssetFacet } from "../../src/facets";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
  type BlockHost,
} from "../../src/block-widgets/registry";
import { mediaBlockSpec } from "../../src/block-widgets/media-widget";
import { livePreviewPlugin } from "../../src/preview/live-preview";
import { noteEmbedBlockSpec } from "../../src/block-widgets/note-embed-widget";
import { tableBlockSpec } from "../../src/block-widgets/table-widget";
import { previewBuildModeFacet } from "../../src/preview/render-mode";
import {
  createEditorState,
  dumpDecorations,
  testMarkdownFixture,
} from "../_helpers";

/** Open the find panel (the highlighter paints only then) and set a query. */
function withSearch(state: EditorState, query: string): EditorState {
  const view = new EditorView({ state });
  openSearchPanel(view);
  view.dispatch({
    effects: setSearchQuery.of(new SearchQuery({ search: query })),
  });
  const next = view.state;
  view.destroy();
  return next;
}

/** Full live-preview decoration report for a state built with the find panel. */
function reportFor(
  doc: string,
  selection: number | { anchor: number; head: number },
  opts: {
    focused?: boolean;
    search?: string;
    extensions?: Extension[];
  } = {},
) {
  let state = createEditorState(doc, {
    selection,
    extensions: [livePreviewPlugin, search(), ...(opts.extensions ?? [])],
  });
  if (opts.search !== undefined) state = withSearch(state, opts.search);
  return dumpDecorations(state, opts.focused ?? true);
}

describe("embed chip reveal — live mode", () => {
  it("renders a chip when the caret is off the embed line", () => {
    const doc = "line above\n![[attachments/photo.png]]";
    const { report } = testMarkdownFixture(doc, { selection: 0 });
    // The whole `![[...]]` span (indices 11..37) is replaced by the chip.
    expect(report).toHaveReplace(11, 37, "EmbedChipWidget");
  });

  it("leaves the raw embed visible when the caret is on its line", () => {
    const doc = "![[attachments/photo.png]]";
    const { report } = testMarkdownFixture(doc, { selection: 20 });
    // No replace for the embed span — raw syntax stays editable.
    expect(report.replaces.some((r) => r.widget === "EmbedChipWidget")).toBe(
      false,
    );
  });

  it("renders chips for non-image assets (video, pdf) too", () => {
    const doc = "![[clip.mp4]]\n\n![[report.pdf]]";
    // Caret on the empty middle line — both embeds are off the active line.
    const { report } = testMarkdownFixture(doc, { selection: 14 });
    expect(report);
    expect(report).toHaveReplace(0, 13, "EmbedChipWidget");
    expect(report).toHaveReplace(15, 30, "EmbedChipWidget");
  });

  it("renders a chip for embeds with alias syntax", () => {
    const doc = "text\n![[sound.mp3|100x50]]";
    const { report } = testMarkdownFixture(doc, { selection: 0 });
    expect(report).toHaveReplace(5, 26, "EmbedChipWidget");
  });

  it("does not chip plain wikilinks", () => {
    const doc = "word [[Note]] word";
    const { report } = testMarkdownFixture(doc, { selection: 0 });
    expect(report.replaces.some((r) => r.widget === "EmbedChipWidget")).toBe(
      false,
    );
  });
});

describe("embed chip — reading mode (never raw, no chip)", () => {
  it("does not emit a chip regardless of caret position", () => {
    const doc = "![[attachments/photo.png]]";
    for (const selection of [0, 20]) {
      const { report } = testMarkdownFixture(doc, {
        renderMode: "reading",
        selection,
      });
      expect(
        report.replaces.some((r) => r.widget === "EmbedChipWidget"),
        `selection=${selection}`,
      ).toBe(false);
    }
  });
});

describe("embed reveal policy", () => {
  const doc = "line above\n![[attachments/photo.png]]";

  it("keeps the chip rendered under a non-empty drag selection (ADR-0142)", () => {
    expect(reportFor(doc, { anchor: 5, head: 30 })).toHaveReplace(
      11,
      37,
      "EmbedChipWidget",
    );
  });

  it("keeps the chip rendered in a blurred pane", () => {
    expect(reportFor(doc, 20, { focused: false })).toHaveReplace(
      11,
      37,
      "EmbedChipWidget",
    );
  });

  it("reveals the raw embed when a find match overlaps it", () => {
    const report = reportFor(doc, 0, { search: "photo" });
    expect(
      report.replaces.some((r) => r.widget === "EmbedChipWidget"),
    ).toBe(false);
  });
});

describe("live-preview real media", () => {
  const resolveMedia = (target: string): string | null =>
    target.endsWith(".png") ||
    target.endsWith(".mp4") ||
    target.endsWith(".mp3")
      ? `asset:///vault/${target}`
      : null;
  const mediaExtensions: Extension[] = [
    resolveAssetFacet.of(resolveMedia),
    blockWidgetSpecsFacet.of(mediaBlockSpec),
    blockHostFacet.of({ resolveAsset: resolveMedia }),
    blockWidgetKernel,
  ];

  it("renders a real media widget off the active line when the target resolves", () => {
    const doc = "line above\n![[attachments/photo.png]]";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(11, 37, "BlockWidget");
  });

  it("renders video and audio embeds as real media too", () => {
    const doc = "![[clip.mp4]]\n\n![[sound.mp3]]";
    const { report } = testMarkdownFixture(doc, {
      selection: 14, // empty middle line — neither embed is active
      extensions: [mediaExtensions],
    });
    expect(report);
    expect(report).toHaveReplace(0, 13, "BlockWidget");
    expect(report).toHaveReplace(15, 29, "BlockWidget");
  });

  it("keeps the fallback chip for unresolved targets — never a broken <img>", () => {
    const doc = "line above\n![[ghost.png]]";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [resolveAssetFacet.of(() => null)],
    });
    expect(report).toHaveReplace(11, 25, "EmbedChipWidget");
  });

  it("keeps the rendered image on a bare caret (explicit reveal) and reveals audio/video/pdf beside-source", () => {
    const imgDoc = "![[attachments/photo.png]]";
    const imgReport = testMarkdownFixture(imgDoc, {
      selection: 1,
      extensions: [mediaExtensions],
    }).report;
    // Images use explicit reveal: bare caret keeps the image rendered inline.
    expect(imgReport.replaces.some((entry) => entry.from === 0 && entry.to === imgDoc.length)).toBe(true);

    const videoDoc = "![[clip.mp4]]";
    const videoReport = testMarkdownFixture(videoDoc, {
      selection: 1,
      extensions: [mediaExtensions],
    }).report;
    expect(videoReport.replaces.some((entry) => entry.from < entry.to)).toBe(false);
    const preview = videoReport.replaces.filter(
      (entry) => entry.from === entry.to && entry.widget === "BlockWidget",
    );
    expect(preview).toHaveLength(1);
    expect(preview[0].from).toBe(videoDoc.length);
  });

  it("renders standard markdown images as EmbedMediaWidget in live preview", () => {
    const doc = "line above\n![alt text|400x300](attachments/photo.png)";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(11, 53, "BlockWidget");
  });

  it("renders web url images as a save chip, never an <img>", () => {
    // Production `img-src` has no `https:`, so a remote image is blocked. The
    // chip carries the host and one explicit Save action; loading in place
    // would be a silent egress the policy forbids.
    const doc = "![web image|300](https://example.com/photo.png)";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(0, 47, "RemoteImageChipWidget");
  });

  it("renders wikilinks with dimensions as EmbedMediaWidget", () => {
    const doc = "above\n![[attachments/photo.png|450x300]]";
    const from = doc.indexOf("![[");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [mediaExtensions],
    });
    expect(report).toHaveReplace(from, doc.length, "BlockWidget");
  });

  it("keeps the raw source visible under the caret for broken embeds, chip off it", () => {
    const never = resolveAssetFacet.of(() => null);
    const doc = "![[ghost.png]]";
    const onLine = testMarkdownFixture(doc, {
      selection: 5,
      extensions: [never],
    });
    expect(
      onLine.report.replaces.some(
        (r) =>
          r.widget === "EmbedChipWidget" || r.widget === "BlockWidget",
      ),
    ).toBe(false);
    const offLine = testMarkdownFixture("line above\n![[ghost.png]]", {
      selection: 0,
      extensions: [never],
    });
    expect(offLine.report).toHaveReplace(11, 25, "EmbedChipWidget");
  });
});

describe("note embeds in the single walk", () => {
  const host: BlockHost = {
    sourcePath: () => "Host.md",
    findLinkTarget: (target) =>
      target === "Note"
        ? { path: "Note.md", type: "note", leafKind: "markdown" }
        : undefined,
    readNoteText: async () => "# Note title\n\nBody",
    resolveSubpath: () => null,
  };
  const noteExtensions: Extension[] = [
    blockWidgetSpecsFacet.of(noteEmbedBlockSpec),
    blockHostFacet.of(host),
    blockWidgetKernel,
  ];

  it("renders a resolved note embed as a block widget instead of a chip", () => {
    const doc = "above\n![[Note]]";
    const from = doc.indexOf("![[");
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: noteExtensions,
    });
    expect(report).toHaveReplace(from, doc.length, "BlockWidget");
  });

  it("keeps the chip for an unresolved media target", () => {
    const { report } = testMarkdownFixture("line above\n![[photo.png]]", {
      selection: 0,
      extensions: noteExtensions,
    });
    expect(report).toHaveReplace(11, 25, "EmbedChipWidget");
  });

  it("renders a note embed in reading mode through the same block widget", () => {
    const { report } = testMarkdownFixture("![[Note]]", {
      selection: 0,
      renderMode: "reading",
      extensions: noteExtensions,
    });
    expect(report).toHaveReplace(0, 9, "BlockWidget");
  });

  it("renders a note embed in document build mode", () => {
    const { report } = testMarkdownFixture("![[Note]]", {
      selection: 0,
      renderMode: "reading",
      extensions: [
        ...noteExtensions,
        previewBuildModeFacet.of("document"),
      ],
    });
    expect(report).toHaveReplace(0, 9, "BlockWidget");
  });

  it("keeps a note embed in a table cell on the table widget's inline path", () => {
    const doc = "| a |\n| --- |\n| ![[Note]] |";
    const { report } = testMarkdownFixture(doc, {
      selection: 0,
      extensions: [
        ...noteExtensions,
        blockWidgetSpecsFacet.of(tableBlockSpec),
      ],
    });
    // One replace for the table; its cells stay out of the note-embed spec.
    expect(report.replaces).toHaveLength(1);
    expect(report.replaces[0].widget).toBe("BlockWidget");
    expect(report.replaces[0].to).toBe(doc.length);
  });
});
